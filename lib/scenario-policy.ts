import { createHash } from "node:crypto";
import type { DiscoveryConfig, DiscoveryState, ScenarioCandidate, ScenarioDefinition } from "./scenario-types";
import type { RunCredentials } from "./types";

const DANGEROUS = /\b(?:delete|destroy|remove|erase|purge|pay|purchase|buy|checkout|subscribe|unsubscribe|send|publish|post|invite|transfer|withdraw|refund|cancel|terminate|logout|log\s*out|sign\s*out|security|password|credential|token|secret|permission|billing|settings|disable|enable|revoke|reset|execute|download|export|upload|install|create|save|update|submit|confirm|accept|approve|reject|authorize|grant|change|edit|disconnect|register|signup|sign\s*up|upgrade|downgrade|share|redeem|deploy|start\s+trial|place\s+order)\b/i;
const SENSITIVE_KEY = /password|passwd|secret|token|authorization|credential|session|cookie|api.?key|code|email|username/i;
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

/** Redacts supplied values even when short, and common bearer/token representations. */
export function discoveryRedactor(credentials: RunCredentials | null) {
  const secrets = credentials ? [credentials.password, credentials.username, credentials.notes].filter((value): value is string => !!value).sort((a, b) => b.length - a.length) : [];
  return (text: string) => {
    let result = text;
    for (const secret of secrets) {
      for (const representation of new Set([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)])) {
        result = result.split(representation).join("[redacted]");
      }
    }
    return result.replace(/\bBearer\s+[^\s"'<>]+/gi, "Bearer [redacted]")
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted]")
      .replace(/((?:password|secret|token|api[_-]?key|authorization)\s*[:=]\s*)[^\s,;"'<>]+/gi, "$1[redacted]");
  };
}

/** Evidence URLs retain semantic query identity, but never query values or embedded credentials. */
export function evidenceUrl(raw: string, redact: (text: string) => string): string {
  try {
    const url = new URL(raw);
    url.username = "";
    url.password = "";
    for (const key of [...new Set(url.searchParams.keys())]) {
      const values = url.searchParams.getAll(key);
      url.searchParams.delete(key);
      for (const value of values) url.searchParams.append(key, SENSITIVE_KEY.test(key) ? "[redacted]" : `value-${digest(value).slice(0, 12)}`);
    }
    // Hash fragments can contain access tokens; preserve ordinary SPA routes only.
    if (/[?=&]/.test(url.hash)) url.hash = "[redacted]";
    return redact(url.href);
  } catch {
    return "[invalid URL]";
  }
}

function matchesPath(path: string, pattern: string): boolean {
  const value = pattern.trim();
  if (!value) return false;
  const escaped = value.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return value.includes("*") ? new RegExp(`^${escaped}$`).test(path) : path === value || path.startsWith(value.endsWith("/") ? value : `${value}/`);
}

export function navigationDecision(raw: string, config: DiscoveryConfig): string | undefined {
  let url: URL;
  try { url = new URL(raw); } catch { return "Invalid navigation URL."; }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "Only HTTP(S) URLs without credentials are permitted.";
  const target = new URL(config.targetUrl);
  const domains = config.allowedDomains.length ? config.allowedDomains : [target.host];
  if (!domains.some((domain) => {
    try {
      const allowed = new URL(domain.includes("://") ? domain : `https://${domain}`);
      return allowed.host.toLowerCase() === url.host.toLowerCase();
    } catch { return false; }
  })) return "Navigation leaves the explicitly allowed domains.";
  const decodedLocation = decodeURIComponentSafe(`${url.pathname}${url.search}${url.hash}`);
  if (/%[0-9a-f]{2}/i.test(decodedLocation)) return "Ambiguous nested URL encoding is not permitted.";
  const decodedPath = decodeURIComponentSafe(url.pathname).replace(/\\/g, "/").replace(/\/+/g, "/");
  const canonicalPath = new URL(`https://scope.invalid${decodedPath}`).pathname;
  const hashPath = decodeURIComponentSafe(url.hash.slice(1));
  const paths = [url.pathname, canonicalPath, ...(hashPath.startsWith("/") ? [hashPath.split("?")[0]] : [])];
  if (paths.some((pathname) => config.excludePaths.some((pattern) => matchesPath(pathname, pattern)))) return "Navigation matches an excluded path.";
  if (config.includePaths.length && !paths.some((pathname) => config.includePaths.some((pattern) => matchesPath(pathname, pattern)))) return "Navigation is outside included paths.";
  if (DANGEROUS.test(decodeURIComponentSafe(`${url.pathname} ${url.search} ${url.hash}`).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_/=?&#]/g, " "))) return "Potentially mutating or sensitive URL is blocked.";
  return undefined;
}

function decodeURIComponentSafe(value: string) {
  try { return decodeURIComponent(value); } catch { return value; }
}


export type DiscoveryLoginPhase = { origin: string; until: number; requests: number };

/** Method/scope backstop. Callers MUST additionally run isSafeRequestUrl for every request. */
export function requestDecision(
  raw: string,
  method: string,
  navigation: boolean,
  config: DiscoveryConfig,
  login?: DiscoveryLoginPhase,
  now = Date.now(),
): string | undefined {
  const scope = navigationDecision(raw, navigation ? config : { ...config, includePaths: [] });
  if (scope) return scope;
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return undefined;
  const url = new URL(raw);
  const authPath = /(?:^|\/)(?:auth|login|signin|sign-in|sign_in|session|sessions|oauth)(?:\/|$)/i.test(url.pathname);
  if (method === "POST" && login && login.origin === url.origin && now < login.until && login.requests < 4 && authPath) return undefined;
  return "Unsafe request method blocked outside the narrowly bounded same-origin login phase.";
}
export type ObservedControl = {
  kind: "link" | "tab" | "expander" | "button";
  label: string;
  href?: string;
  selected?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  form?: boolean;
};

export function controlDecision(control: ObservedControl, config: DiscoveryConfig): string | undefined {
  if (control.disabled) return "Control is disabled.";
  if (!control.label.trim()) return "Control has no accessible label.";
  if (DANGEROUS.test(control.label.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " "))) return "Dangerous or security-sensitive interaction is never authorized by discovery.";
  if (control.kind === "link") return control.href ? navigationDecision(control.href, config) : "Link has no navigable HTTP(S) destination.";
  if (control.form) return "Form submission is not authorized outside the bounded login phase.";
  if (control.kind === "tab" || control.kind === "expander") return undefined;
  if (config.allowedInteractions.includes(control.label)) return undefined;
  return "Nontrivial interaction requires an exact allowedInteractions label; mutations remain prohibited.";
}

export function meaningfulSignature(url: string, role: string, title: string, facts: string[], controls: ObservedControl[]): string {
  // Normalize recognizable clocks, not dates, business counts or entity identities.
  const stable = (value: string) => value
    .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?\b/g, "[timestamp]")
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?\b/gi, "[clock]")
    .replace(/\b\d+\s+(?:seconds?|minutes?|hours?)\s+ago\b/gi, "[relative time]");
  return digest(JSON.stringify({ url, role, title: stable(title), facts: facts.map(stable), controls: controls.map(({ kind, label, href, selected, expanded, disabled }) => ({ kind, label: stable(label), href, selected, expanded, disabled })) }));
}

export class DiscoveryBudget {
  readonly deadline: number;
  readonly actions: number;
  readonly states: number;
  readonly calls: number;
  readonly tokens: number;
  private attempted = new Set<string>();
  constructor(config: DiscoveryConfig, now = Date.now()) {
    const bound = (value: number, max: number) => Number.isFinite(value) ? Math.max(0, Math.min(max, Math.floor(value))) : 0;
    this.actions = bound(config.maxActions, 200);
    this.states = bound(config.maxStates, 100);
    this.calls = bound(config.maxModelCalls, 50);
    this.tokens = bound(config.maxTokens, 200_000);
    this.deadline = now + bound(config.maxMinutes * 60_000, 20 * 60_000);
  }
  reason(actionsTaken: number, stateCount: number, now = Date.now()): string | undefined {
    if (now >= this.deadline) return "Exploration time budget exhausted.";
    if (actionsTaken >= this.actions) return "Exploration action budget exhausted.";
    if (stateCount >= this.states) return "Exploration state budget exhausted.";
    return undefined;
  }
  /** Signatures, not URLs, identify work, so tabs on the same URL remain distinct. */
  claim(signature: string, actionIdentity: string): boolean {
    const key = `${signature}\0${actionIdentity}`;
    if (this.attempted.has(key)) return false;
    this.attempted.add(key);
    return true;
  }
}

export function loginOutcome(passwordVisible: boolean, authenticatedMarkerVisible: boolean, errorText: string): string | undefined {
  if (errorText) return `Login blocked: ${errorText}`;
  if (passwordVisible) return "Login blocked: the password form remains visible (invalid credentials, MFA, CAPTCHA, or another prerequisite).";
  if (!authenticatedMarkerVisible) return "Login blocked: no explicit authenticated UI marker was observed; disappearance of a form is not proof of login.";
  return undefined;
}

const text = (value: unknown, name: string, max = 3000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(`Invalid candidate ${name}.`);
  return value.trim();
};

/** Model output is data only. Observed steps/oracles are reconstructed from server evidence. */
export function synthesizeCandidates(
  payload: unknown,
  states: DiscoveryState[],
  facts: Map<string, string[]>,
  config: DiscoveryConfig,
  redact: (text: string) => string,
  now = Date.now(),
): ScenarioCandidate[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid scenario synthesis response.");
  if (!("candidates" in payload) || Object.keys(payload).some((key) => key !== "candidates")) throw new Error("Invalid scenario synthesis envelope.");
  const rows = payload.candidates;
  if (!Array.isArray(rows) || rows.length > 40) throw new Error("Scenario synthesis must return at most 40 candidates.");
  const byId = new Map(states.map((state) => [state.id, state]));
  const seen = new Set<string>();
  const result: ScenarioCandidate[] = [];
  for (const item of rows) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid scenario candidate.");
    const row = item as Record<string, unknown>;
    const state = byId.get(text(row.endStateId, "endStateId", 80));
    if (!state) throw new Error("Candidate references an unobserved state.");
    const keys = ["title", "preconditions", "steps", "expectedResult", "oracle", "oracleQuote", "evidenceStateIds", "endStateId", "sourceKind", "rationale"];
    if (Object.keys(row).some((key) => !keys.includes(key)) || keys.some((key) => !(key in row))) throw new Error("Candidate does not match the structured proposal schema.");
    if (typeof row.oracleQuote !== "string" || row.oracleQuote.length > 3000) throw new Error("Invalid oracle quote.");
    if (!Array.isArray(row.steps) || row.steps.length > 30 || row.steps.some((step) => typeof step !== "string" || step.length > 1000)) throw new Error("Invalid bounded candidate steps.");
    if (!Array.isArray(row.evidenceStateIds) || !row.evidenceStateIds.length || row.evidenceStateIds.length > 80 || row.evidenceStateIds.some((id) => typeof id !== "string" || !byId.has(id))) throw new Error("Candidate evidence must reference observed states only.");
    if (!row.evidenceStateIds.includes(state.id)) throw new Error("Candidate end state must be included in its evidence.");
    if (row.sourceKind !== "observed" && row.sourceKind !== "hypothesis") throw new Error("Invalid candidate source kind.");
    if (row.oracle !== "observed" && row.oracle !== "requirements") throw new Error("Generated candidates cannot invent user-approved oracles.");
    let expectedResult = text(row.expectedResult, "expectedResult");
    const quote = typeof row.oracleQuote === "string" ? row.oracleQuote.trim() : "";
    if (row.oracle === "observed" && !(facts.get(state.id) ?? []).includes(expectedResult)) throw new Error("Observed oracle must exactly quote an observed end-state fact.");
    if (row.oracle === "requirements" && (!quote || !config.requirements.includes(quote))) throw new Error("Requirements oracle needs an exact supplied requirements quote.");
    let steps: string[];
    if (row.sourceKind === "observed") {
      if (!state.path.length) throw new Error("Observed scenario has no executed path.");
      steps = [...state.path];
    } else {
      if (!Array.isArray(row.steps) || !row.steps.length || row.steps.length > 30) throw new Error("Hypothesis needs bounded proposed steps.");
      steps = row.steps.map((step) => text(step, "step", 1000));
    }
    expectedResult = redact(expectedResult);
    const definition: ScenarioDefinition = {
      title: redact(text(row.title, "title", 240)),
      preconditions: redact(text(row.preconditions, "preconditions")),
      steps: steps.map(redact), expectedResult,
      oracle: row.oracle, role: state.role,
      evidenceStateIds: [...new Set(row.evidenceStateIds as string[])],
      sourceKind: row.sourceKind,
      rationale: redact(`${text(row.rationale, "rationale")}${row.oracle === "requirements" ? `\nRequirements source: ${quote}` : ""}${row.sourceKind === "hypothesis" ? "\nProposed variant; this path has not been executed." : "\nSteps were observed during exploration, not validated against an independent assertion."}`),
    };
    const fingerprint = digest(JSON.stringify({ role: definition.role, preconditions: definition.preconditions, steps: definition.steps, expectedResult, oracle: definition.oracle, sourceKind: definition.sourceKind }));
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    result.push({ ...definition, id: `SC-${digest(`${fingerprint}:${now}`).slice(0, 12)}`, revision: 1, status: "suggested", history: [], fingerprint, change: "new" });
  }
  return result;
}
