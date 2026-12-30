import { existsSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser as PlaywrightBrowser, type BrowserContext, type Page } from "playwright";
import { checkTargetUrl, isSafeRequestUrl } from "./safety";
import type { Bug, ConsoleEntry, ConsoleLevel, NetworkEntry, ReplaySegment } from "./types";
import { controlDecision, navigationDecision, requestDecision, type DiscoveryLoginPhase, type ObservedControl } from "./scenario-policy";
import type { DiscoveryConfig } from "./scenario-types";

const MAX_SNAPSHOT_CHARS = 20_000;
const MAX_PENDING_LOGS = 10_000;
const MAX_LOG_TEXT = 2_000;
const VIEWPORT = { width: 1280, height: 800 };

const ABORT_RECORDING_GRACE_MS = 1000;
const REPLAY_POSTROLL_MS = 1200;
// A reproduction redoes one bug's minimal steps. Longer windows are general testing, not focused evidence.
const MAX_REPRODUCTION_MS = 150_000;
const MAX_REPRODUCTION_ACTIONS = 20;
const VIDEO_FPS = 25;

const consoleLevel = (type: string): ConsoleLevel => {
  if (type === "error" || type === "warning" || type === "info" || type === "debug" || type === "log") return type;
  return type === "assert" ? "error" : "log";
};

type RecordingArtifact = { saveAs(file: string): Promise<void> };
type Recording = {
  name: string;
  start: Promise<void>;
  stop?: Promise<void>;
  started: boolean;
  saved: boolean;
  artifact?: RecordingArtifact;
  firstFrameAt?: number;
  endedAt?: number;
  origin?: number;
};
type ActiveInterval = { page: Page; start: number; end?: number };
type Replay = NonNullable<Bug["replay"]>;

/** FFmpeg writes the recorder's creation_time as Matroska Info/DateUTC. */
async function videoCreationTime(file: string): Promise<number | undefined> {
  const handle = await open(file, "r");
  try {
    const header = Buffer.alloc(16_384);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    const findDate = (from: number, to: number): number | undefined => {
      let offset = from;
      while (offset < to) {
        const idStart = offset;
        let idLength = 1;
        while (idLength <= 4 && !(header[offset] & (0x80 >> (idLength - 1)))) idLength++;
        if (idLength > 4 || offset + idLength >= to) return;
        const id = header.readUIntBE(idStart, idLength);
        offset += idLength;
        let sizeLength = 1;
        while (sizeLength <= 8 && !(header[offset] & (0x80 >> (sizeLength - 1)))) sizeLength++;
        if (sizeLength > 8 || offset + sizeLength > to) return;
        let size = header[offset] & (0xff >> sizeLength);
        for (let i = 1; i < sizeLength; i++) size = Math.min(bytesRead, size * 256 + header[offset + i]);
        offset += sizeLength;
        const end = Math.min(to, offset + size);
        if (id === 0x4461 && size === 8 && end - offset === 8) {
          return Date.UTC(2001, 0, 1) + Number(header.readBigInt64BE(offset) / BigInt(1_000_000));
        }
        // Only descend into Segment and Info, never JPEG/video packet payloads.
        if (id === 0x18538067 || id === 0x1549a966) {
          const date = findDate(offset, end);
          if (date !== undefined) return date;
        }
        offset = end;
      }
    };
    return findDate(0, bytesRead);
  } finally {
    await handle.close();
  }
}
export class Browser {
  private page!: Page;
  private notes: string[] = [];
  private lastSnapshot = "";
  private shots = 0;
  private videos: string[] = [];
  private downloads = new Set<string>();
  private consoleLogs: ConsoleEntry[] = [];
  private networkLogs: NetworkEntry[] = [];
  private recordings = new Map<Page, Recording>();
  private activeIntervals: ActiveInterval[] = [];
  private reproductionStart?: number;
  private reproductionActions = 0;
  private reproductionFirstActionAt?: number;
  private replays: { start: number; end: number; replay: Replay }[] = [];
  private recordingErrors: string[] = [];
  private closing?: Promise<string[]>;
  private context!: BrowserContext;
  private readonly cancelled = Promise.withResolvers<void>();
  private loginPhase?: DiscoveryLoginPhase;
  private readonly onAbort = () => {
    this.cancelled.resolve();
    void this.close().catch((error) => this.recordingError("finish browser recording cleanup", error));
  };

  private constructor(
    private browser: Promise<PlaywrightBrowser>,
    private dir: string,
    private onFrame: (jpeg: Buffer) => void,
    private signal: AbortSignal,
    private discoveryPolicy?: DiscoveryConfig,
  ) {
    signal.addEventListener("abort", this.onAbort, { once: true });
  }

  /** `onFrame` receives live JPEG frames of the active tab. Each tab is also recorded to a video file. */
  static async launch(dir: string, onFrame: (jpeg: Buffer) => void, signal: AbortSignal, discoveryPolicy?: DiscoveryConfig) {
    signal.throwIfAborted();
    const b = new Browser(chromium.launch({ headless: process.env.HEADLESS !== "false" }), dir, onFrame, signal, discoveryPolicy);
    try {
      if (signal.aborted) b.onAbort();
      await Promise.race([
        b.initialize(),
        b.cancelled.promise.then(() => signal.throwIfAborted()),
      ]);
      signal.throwIfAborted();
      return b;
    } catch (error) {
      await b.close();
      if (b.recordingErrors.length) {
        throw new AggregateError(
          b.recordingErrors.map((message) => new Error(message)),
          `${error instanceof Error ? error.message : String(error)}\n${b.recordingErrors.join("\n")}`,
          { cause: error },
        );
      }
      throw error;
    }
  }

  private async initialize() {
    const browser = await this.browser;
    if (this.closing) return;
    const context = await browser.newContext({ viewport: VIEWPORT, ...(this.discoveryPolicy && { serviceWorkers: "block" as const, acceptDownloads: false }) });
    if (this.closing) return;
    this.context = context;
    context.setDefaultTimeout(10_000);
    await context.route("**/*", async (route) => {
      const request = route.request();
      const reason = this.discoveryPolicy ? requestDecision(request.url(), request.method(), request.isNavigationRequest(), this.discoveryPolicy, this.loginPhase) : undefined;
      if (!reason && await isSafeRequestUrl(request.url())) {
        if (request.method() === "POST" && this.loginPhase) this.loginPhase.requests++;
        if (this.discoveryPolicy) {
          try {
            const response = await route.fetch({ maxRedirects: 0 });
            const location = response.headers().location;
            if (location && response.status() >= 300 && response.status() < 400) {
              const destination = new URL(location, request.url()).href;
              const redirectReason = requestDecision(destination, request.method(), request.isNavigationRequest(), this.discoveryPolicy, this.loginPhase);
              if (redirectReason || !await isSafeRequestUrl(destination)) {
                this.note("Redirect blocked by discovery safety policy.");
                await route.abort("blockedbyclient");
                return;
              }
            }
            await route.fulfill({ response });
          } catch {
            this.note("Discovery request could not be completed under the safety policy.");
            await route.abort("failed").catch(() => {});
          }
        } else {
          await route.continue();
        }
      } else {
        this.note(`Request blocked by browser safety policy${reason ? `: ${reason}` : "."}`);
        await route.abort("blockedbyclient");
      }
    });
    if (this.discoveryPolicy) await context.routeWebSocket("**/*", async (socket) => {
      await isSafeRequestUrl(socket.url());
      this.note("WebSocket traffic was blocked by discovery safety policy.");
      socket.close({ code: 1008, reason: "Discovery restricted-action policy" });
    });
    context.on("page", (p) => this.attach(p));
    const page = await context.newPage();
    if (this.closing) return;
    this.attach(page);
    await Promise.all([...this.recordings.values()].map((recording) => recording.start));
  }

  /** Idempotently finalizes recordings, closes the browser, and returns existing video filenames. */
  close(): Promise<string[]> {
    return (this.closing ??= this.finalize());
  }

  private async finalize(): Promise<string[]> {
    let browser: PlaywrightBrowser;
    try {
      browser = await this.browser;
    } catch {
      this.signal.removeEventListener("abort", this.onAbort);
      return [];
    }
    // Do not wait for page actions. Give recordings a brief chance to save before
    // forcibly closing on cancellation, even if a recording command never settles.
    const endedAt = Date.now();
    const active = this.activeIntervals.at(-1);
    if (active && active.end === undefined) active.end = endedAt;
    let finished = false;
    const recordings = Promise.all([...this.recordings.keys()].map((page) => this.stopRecording(page))).then(() => {
      finished = true;
    });
    const deadline = Promise.withResolvers<void>();
    let timer: NodeJS.Timeout | undefined;
    void this.cancelled.promise.then(() => {
      if (!finished) timer = setTimeout(deadline.resolve, ABORT_RECORDING_GRACE_MS);
    });
    await Promise.race([recordings, deadline.promise]);
    clearTimeout(timer);
    if (!finished) {
      this.recordingErrors.push(
        `Recording finalization did not finish within ${ABORT_RECORDING_GRACE_MS} ms after cancellation; ` +
          "the browser was forced closed and videos may be incomplete.",
      );
    } else {
      try {
        await this.context?.close();
      } catch (error) {
        this.recordingError("close browser context and finalize recordings", error);
      }
    }
    try {
      await browser.close();
    } catch (error) {
      this.recordingError("close browser and finalize recordings", error);
    }
    this.signal.removeEventListener("abort", this.onAbort);
    const videos = this.videos.filter((name) => existsSync(path.join(this.dir, name)));
    this.refreshReplays();
    return videos;
  }

  getRecordingErrors(): string[] {
    return [...this.recordingErrors];
  }

  private recordingError(action: string, error: unknown) {
    this.recordingErrors.push(`Could not ${action}: ${error instanceof Error ? error.message : String(error)}`);
  }

  listDownloads(): string[] {
    return [...this.downloads];
  }

  drainConsoleLogs(): ConsoleEntry[] {
    const logs = this.consoleLogs;
    this.consoleLogs = [];
    return logs;
  }

  drainNetworkLogs(): NetworkEntry[] {
    const logs = this.networkLogs;
    this.networkLogs = [];
    return logs;
  }

  private pushLog<T>(logs: T[], entry: T) {
    logs.push(entry);
    if (logs.length > MAX_PENDING_LOGS) logs.splice(0, logs.length - MAX_PENDING_LOGS);
  }

  /** The marker precedes all actions and is consumed by the next report only. */
  beginReproduction() {
    this.reproductionStart = Date.now();
    this.reproductionActions = 0;
    this.reproductionFirstActionAt = undefined;
  }

  /**
   * Anchor the clip at the first attempted action after the marker, not at the
   * marker itself. Model turns and unrelated browsing must not enter the evidence.
   */
  private notePageAction() {
    if (this.reproductionStart === undefined) return;
    this.reproductionFirstActionAt ??= Date.now();
  }

  /** Only an action that completed without a tool error satisfies the evidence gate. */
  private countReproductionAction() {
    if (this.reproductionStart !== undefined) this.reproductionActions++;
  }

  /**
   * Discards an open reproduction marker, e.g. when the worker records a test outcome and so
   * has moved on. A later report must start a fresh reproduction instead of inheriting footage
   * of unrelated testing. Returns whether a marker was open.
   */
  cancelReproduction(): boolean {
    const open = this.reproductionStart !== undefined;
    this.reproductionStart = undefined;
    this.reproductionActions = 0;
    this.reproductionFirstActionAt = undefined;
    return open;
  }

  /** Both original reports and independent checks require fresh, focused browser actions. */
  consumeReproduction() {
    const markedStart = this.reproductionStart;
    if (markedStart === undefined || this.reproductionActions === 0) {
      throw new Error("A focused reproduction is required: call begin_reproduction and redo this bug's browser steps before recording the result.");
    }
    const start = this.reproductionFirstActionAt ?? markedStart;
    const actions = this.reproductionActions;
    const elapsed = Date.now() - start;
    this.cancelReproduction();
    if (actions > MAX_REPRODUCTION_ACTIONS || elapsed > MAX_REPRODUCTION_MS) {
      throw new Error(`This reproduction is not focused: it spans ${actions} browser actions over ${Math.round(elapsed / 1000)} s, so its clip would mostly show unrelated testing. Call begin_reproduction again, redo only this bug's minimal steps (at most ${MAX_REPRODUCTION_ACTIONS} actions), then call report_bug while the failure is visible.`);
    }
    return start;
  }

  /** Called after the bug screenshot; hold the observed failure on screen before ending. */
  async captureReplay(): Promise<Replay> {
    const start = this.consumeReproduction();
    const replay: Replay = { kind: "reproduction", segments: [] };
    const postroll = Promise.withResolvers<void>();
    const timer = setTimeout(postroll.resolve, REPLAY_POSTROLL_MS);
    try {
      await Promise.race([postroll.promise, this.cancelled.promise]);
      this.signal.throwIfAborted();
    } finally {
      clearTimeout(timer);
    }
    const end = Date.now();
    this.replays.push({ start, end, replay });
    this.refreshReplays();
    return replay;
  }

  private refreshReplays() {
    for (const request of this.replays) {
      const segments: ReplaySegment[] = [];
      for (const interval of this.activeIntervals) {
        const recording = this.recordings.get(interval.page);
        if (!recording?.saved || recording.origin === undefined || recording.firstFrameAt === undefined) continue;
        const startAt = Math.max(request.start, interval.start, recording.origin);
        const endAt = Math.min(request.end, interval.end ?? request.end, recording.endedAt ?? request.end);
        if (endAt <= startAt) continue;
        // The output is CFR at 25 fps. Include boundary frames rather than cutting off an action.
        const start = Math.floor((startAt - recording.origin) * VIDEO_FPS / 1000) / VIDEO_FPS;
        const end = Math.ceil((endAt - recording.origin) * VIDEO_FPS / 1000) / VIDEO_FPS;
        if (end > start) segments.push({ video: recording.name, start, end });
      }
      // Keep the replay object attached to the Bug: active files are only saved on stop.
      request.replay.segments = segments;
    }
  }

  private activate(page: Page, at = Date.now()) {
    const active = this.activeIntervals.at(-1);
    if (active?.page === page && active.end === undefined) return;
    if (active && active.end === undefined) active.end = at;
    this.page = page;
    if (!this.closing) this.activeIntervals.push({ page, start: at });
  }

  private stopRecording(page: Page): Promise<void> {
    const recording = this.recordings.get(page);
    if (!recording) return Promise.resolve();
    recording.endedAt ??= Date.now();
    return (recording.stop ??= (async () => {
      await recording.start;
      if (!recording.started) return;
      try {
        if (page.isClosed()) {
          if (!recording.artifact) throw new Error("Closed tab's recording artifact is unavailable.");
          await recording.artifact.saveAs(path.join(this.dir, recording.name));
        } else {
          try {
            await page.screencast.stop();
          } catch (error) {
            // A popup can close itself while the public stop command is in flight.
            if (!page.isClosed() || !recording.artifact) throw error;
            await recording.artifact.saveAs(path.join(this.dir, recording.name));
          }
        }
        recording.saved = existsSync(path.join(this.dir, recording.name));
        if (recording.saved && recording.firstFrameAt !== undefined) {
          const createdAt = await videoCreationTime(path.join(this.dir, recording.name));
          if (createdAt === undefined) throw new Error("Recording has no creation_time metadata; replay timing is unavailable.");
          // Playwright clamps frameSwapWallTime - creationTimeMs to zero, then
          // FFmpeg (without -copyts) normalizes the first input PTS to media zero.
          recording.origin = Math.max(createdAt, recording.firstFrameAt);
        }
      } catch (error) {
        this.recordingError(`finalize recording ${recording.name}`, error);
      }
      this.refreshReplays();
    })());
  }

  private attach(p: Page) {
    if (this.closing || this.recordings.has(p)) return;
    if (this.page) this.note("A new tab opened and is now the active tab.");
    this.activate(p);
    const video = `video-${this.videos.length + 1}.webm`;
    this.videos.push(video);
    const recording: Recording = { name: video, start: Promise.resolve(), started: false, saved: false };
    this.recordings.set(p, recording);
    recording.start = (async () => {
      try {
        await p.screencast.start({
          path: path.join(this.dir, video),
          size: VIEWPORT,
          fps: VIDEO_FPS,
          onFrame: ({ data, timestamp }) => {
            recording.firstFrameAt ??= timestamp;
            if (!this.closing && this.page === p) this.onFrame(data);
          },
        });
        recording.started = true;
        // Playwright 1.65 saves screencast.path only after sending stop on the
        // page channel. Retain its artifact so self-closing popups can still save.
        // This in-process artifact is not exposed in Playwright's public types.
        const screencast = p.screencast as typeof p.screencast & { _artifact?: RecordingArtifact };
        recording.artifact = screencast._artifact;
      } catch (error) {
        this.recordingError(`start recording ${video}`, error);
      }
      try {
        await p.screencast.showActions({ cursor: "pointer", duration: 800 });
      } catch (error) {
        this.recordingError(`show action annotations for ${video}`, error);
      }
    })();
    p.on("console", (m) => {
      const text = m.text().slice(0, MAX_LOG_TEXT);
      let url: string | undefined;
      try { url = m.location()?.url?.slice(0, MAX_LOG_TEXT) || undefined; } catch { url = undefined; }
      this.pushLog(this.consoleLogs, { at: Date.now(), level: consoleLevel(m.type()), text, ...(url ? { url } : {}) });
      if (m.type() === "error") this.note(`Console error: ${text}`);
    });
    p.on("pageerror", (e) => {
      this.note(`Uncaught page error: ${e.message}`);
      this.pushLog(this.consoleLogs, { at: Date.now(), level: "error", text: e.message.slice(0, MAX_LOG_TEXT) });
    });
    p.on("response", (r) => {
      const request = r.request();
      const status = r.status();
      this.pushLog(this.networkLogs, {
        at: Date.now(),
        method: request.method(),
        url: r.url().slice(0, MAX_LOG_TEXT),
        status,
        resourceType: request.resourceType(),
      });
      if (status >= 400) this.note(`HTTP ${status} ${request.method()} ${r.url()}`);
    });
    p.on("requestfailed", (r) => {
      const error = r.failure()?.errorText;
      this.pushLog(this.networkLogs, {
        at: Date.now(),
        method: r.method(),
        url: r.url().slice(0, MAX_LOG_TEXT),
        status: 0,
        resourceType: r.resourceType(),
        ...(error ? { error } : {}),
      });
      this.note(`Request failed: ${r.method()} ${r.url()}${error ? ` (${error})` : ""}`);
    });
    p.on("dialog", (d) => {
      if (this.discoveryPolicy) {
        this.note(`Dialog (${d.type()}) dismissed by discovery safety policy.`);
        d.dismiss().catch(() => {});
      } else {
        this.note(`Dialog (${d.type()}) accepted automatically: ${d.message()}`);
        d.accept().catch(() => {});
      }
    });
    p.on("download", async (d) => {
      const name = path.basename(d.suggestedFilename());
      const file = path.join(this.dir, "downloads", name);
      try {
        await d.saveAs(file);
        this.downloads.add(name);
        this.note(`Download completed: ${name} (${(await stat(file)).size} bytes)`);
      } catch {
        this.note(`Download failed: ${name}`);
      }
    });
    p.on("close", () => {
      if (this.page === p) {
        const at = Date.now();
        const active = this.activeIntervals.at(-1);
        if (active && active.end === undefined) active.end = at;
        const previous = this.context.pages().filter((page) => page !== p && !page.isClosed()).at(-1);
        if (previous) this.activate(previous, at);
      }
      void this.stopRecording(p);
    });
  }

  private note(text: string) {
    const line = text.slice(0, 300);
    if (!this.notes.includes(line)) this.notes.push(line);
  }

  /** Console errors, failed requests, dialogs, downloads and new tabs seen since the last call. */
  drainNotes() {
    const notes = this.notes.slice(0, 15);
    this.notes = [];
    return notes;
  }

  url() {
    return this.page.url();
  }

  private async settle() {
    await this.page.waitForLoadState("domcontentloaded").catch(() => {});
    await this.page.waitForTimeout(1000).catch(() => {});
    this.countReproductionAction();
  }

  async snapshot() {
    const p = this.page;
    let aria: string;
    try {
      aria = await p.ariaSnapshot({ mode: "ai", timeout: 10_000 });
    } catch (e) {
      aria = `(snapshot failed: ${e instanceof Error ? e.message : e})`;
    }
    this.lastSnapshot = aria;
    const size = p.viewportSize();
    const body = !aria.trim()
      ? "(the page has no visible content)"
      : aria.length > MAX_SNAPSHOT_CHARS
        ? `${aria.slice(0, MAX_SNAPSHOT_CHARS)}\n... (snapshot truncated)`
        : aria;
    return [
      `URL: ${p.url()}`,
      `Title: ${await p.title().catch(() => "")}`,
      `Viewport: ${size?.width}x${size?.height} | Open tabs: ${this.context.pages().length}`,
      body,
    ].join("\n");
  }

  /** Human-readable name of a ref, taken from the latest snapshot. */
  describe(ref: string) {
    const line = this.lastSnapshot.split("\n").find((l) => l.includes(`[ref=${ref}]`));
    const name = line
      ?.replace(/\[[^\]]*\]/g, "")
      .replace(/^[\s-]+/, "")
      .replace(/:\s*$/, "")
      .trim();
    return name || ref;
  }

  async screenshot(checkpoint = false) {
    const name = `shot-${String(++this.shots).padStart(3, "0")}.jpg`;
    try {
      await this.page.screenshot({
        path: path.join(this.dir, name), type: "jpeg", quality: checkpoint ? 95 : 60,
        ...(checkpoint && { animations: "disabled" as const, caret: "hide" as const, timeout: 5000 }),
        ...((checkpoint || this.discoveryPolicy) && { mask: [this.page.locator("input, textarea, [contenteditable=true]")] }),
      });
      return name;
    } catch {
      return undefined;
    }
  }

  private openLoginWindow() {
    if (!this.loginPhase) this.loginPhase = { origin: new URL(this.page.url()).origin, until: Date.now() + 10_000, requests: 0 };
  }

  private async authorizeLogin(): Promise<boolean> {
    if (!this.discoveryPolicy?.allowLogin || !/\/(?:auth|login|signin|sign-in|session)(?:\/|$)/i.test(new URL(this.page.url()).pathname) || /register|signup|sign-up|reset|forgot/i.test(this.page.url())) return false;
    return this.page.locator("input[type=password]:visible").count().then((count) => count === 1);
  }

  private async authorizeInteraction(ref: string, kind: "click" | "fill"): Promise<boolean> {
    if (!this.discoveryPolicy) return false;
    const locator = this.page.getByRef(ref);
    const metadata = await locator.evaluate((element) => {
      const node = element as HTMLElement;
      const input = element as HTMLInputElement;
      const role = node.getAttribute("role");
      const label = node.getAttribute("aria-label") || (input.labels ? Array.from(input.labels).map((label) => label.textContent).join(" ") : "") || node.textContent || node.getAttribute("placeholder") || "";
      return {
        kind: node.tagName === "A" ? "link" : role === "tab" ? "tab" : node.hasAttribute("aria-expanded") || node.tagName === "SUMMARY" ? "expander" : "button",
        label: label.trim(), href: node.tagName === "A" ? (element as HTMLAnchorElement).href : undefined,
        disabled: input.disabled || node.getAttribute("aria-disabled") === "true",
        loginForm: !!node.closest("form")?.querySelector("input[type=password]") && !!node.closest("form")?.querySelector('input[type=email], input[autocomplete=username], input[name*=user], input[name*=email]'),
        form: !!node.closest("form"), type: input.type, name: input.name,
        selected: node.getAttribute("aria-selected") === "true", expanded: node.getAttribute("aria-expanded") === "true",
      };
    });
    const login = await this.authorizeLogin();
    if (login && metadata.loginForm && (kind === "fill" && /^(?:password|email|text)$/.test(metadata.type) && /password|email|user|login/i.test(`${metadata.label} ${metadata.name} ${metadata.type}`) || kind === "click" && /^(?:sign\s*in|log\s*in|login|continue)$/i.test(metadata.label))) {
      if (kind === "click") this.openLoginWindow();
      return true;
    }
    const reason = controlDecision({ ...metadata, kind: metadata.kind as ObservedControl["kind"] }, this.discoveryPolicy);
    if (reason || kind === "fill" && !this.discoveryPolicy.allowedInteractions.includes(metadata.label)) throw new Error(`Discovery action blocked: ${reason ?? "field input was not explicitly authorized"}`);
    return false;
  }

  async navigate(url: string) {
    this.notePageAction();
    if (this.discoveryPolicy) {
      const reason = navigationDecision(url, this.discoveryPolicy);
      if (reason) throw new Error(`Discovery navigation blocked: ${reason}`);
    }
    const checked = await checkTargetUrl(url);
    if (!checked.ok) throw new Error(`Navigation blocked: ${checked.reason}.`);
    await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await this.settle();
  }

  async click(ref: string) {
    this.notePageAction();
    await this.authorizeInteraction(ref, "click");
    await this.page.getByRef(ref).click();
    await this.settle();
  }

  async type(ref: string, text: string, submit?: boolean) {
    this.notePageAction();
    const el = this.page.getByRef(ref);
    const login = await this.authorizeInteraction(ref, "fill");
    if (this.discoveryPolicy && submit && !login) throw new Error("Discovery does not permit implicit form submission.");
    await el.fill(text);
    if (submit && login) this.openLoginWindow();
    if (submit) await el.press("Enter");
    await this.settle();
  }

  async press(key: string) {
    this.notePageAction();
    if (this.discoveryPolicy && !/^(?:Tab|Shift\+Tab|Escape|Arrow(?:Up|Down|Left|Right)|PageUp|PageDown|Home|End)$/.test(key)) {
      const focusedLoginControl = await this.page.locator(":focus").evaluate((element) => {
        const form = element.closest("form");
        if (!form?.querySelector("input[type=password]") || !form.querySelector('input[type=email], input[autocomplete=username], input[name*=user], input[name*=email]')) return false;
        const input = element as HTMLInputElement;
        return element.tagName === "INPUT" && /^(?:password|email|text)$/.test(input.type) || /^(?:sign\s*in|log\s*in|login|continue)$/i.test(element.getAttribute("aria-label") || element.textContent || "");
      }).catch(() => false);
      if (key !== "Enter" || !focusedLoginControl || !await this.authorizeLogin()) throw new Error("Discovery blocks keyboard activation outside an authorized login.");
      this.openLoginWindow();
    }
    await this.page.keyboard.press(key);
    await this.settle();
  }

  async selectOption(ref: string, value: string) {
    this.notePageAction();
    await this.authorizeInteraction(ref, "fill");
    await this.page.getByRef(ref).selectOption(value);
    await this.settle();
  }

  async scroll(direction: string) {
    this.notePageAction();
    const height = this.page.viewportSize()?.height ?? 800;
    await this.page.mouse.wheel(0, (direction === "up" ? -1 : 1) * height * 0.9);
    await this.settle();
  }

  async goBack() {
    this.notePageAction();
    await this.page.goBack({ waitUntil: "domcontentloaded" });
    await this.settle();
  }

  async wait(seconds: number) {
    this.notePageAction();
    await this.page.waitForTimeout(Math.min(Math.max(seconds, 1), 30) * 1000);
    this.countReproductionAction();
  }

  async setViewport(width: number, height: number) {
    this.notePageAction();
    await this.page.setViewportSize({ width, height });
    await this.settle();
  }

  async upload(ref: string, file: string) {
    this.notePageAction();
    if (this.discoveryPolicy) throw new Error("Uploads require a separate authorized testing run, not restricted discovery validation.");
    const [chooser] = await Promise.all([this.page.waitForEvent("filechooser"), this.page.getByRef(ref).click()]);
    await chooser.setFiles(file);
    await this.settle();
  }

  async closeTab() {
    if (this.context.pages().length < 2) throw new Error("Only one tab is open; it cannot be closed.");
    this.notePageAction();
    const page = this.page;
    await this.stopRecording(page);
    try {
      await page.close();
    } catch (error) {
      this.recordingError(`close tab for recording ${this.recordings.get(page)?.name}`, error);
      throw error;
    }
    await this.settle();
  }
}
