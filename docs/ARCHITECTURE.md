# QASCADE — architecture

This document describes how the system is built: the frontend, the backend, the data model,
the browser engine, security boundaries and deployment. It reflects the code in this repository;
where the implementation has a sharp edge, the edge is documented rather than smoothed over.

## 1. System shape

```text
┌────────────────────┐        ┌─────────────────────┐
│ Browser            │        │ Neon Auth           │
│ (user session)     │◄──────►│ cookies / sessions  │
└─────────┬──────────┘        └─────────────────────┘
          │ HTTPS
          ▼
┌──────────────────────────────────────────────┐
│ Next.js web app (app/, lib/auth, proxy.ts)   │
│  • pages + client components                 │
│  • REST route handlers                       │
│  • validation, ownership, quotas             │
└───────┬───────────────────────┬──────────────┘
        │ SQL                   │ files
        ▼                       ▼
┌──────────────────┐    ┌──────────────────────┐
│ Neon Postgres    │    │ data/ volume         │
│  qa_sessions     │    │  sessions/<id>/...   │
│  qa_jobs         │    │  frames/<id>.jpg     │
└───────┬──────────┘    └──────────┬───────────┘
        │ claimJob()               │
        ▼                          │
┌──────────────────────────────────┴───────────┐
│ Worker process (worker.ts → lib/worker.ts)   │
│  • runSessionJob() → lib/agent.ts            │
│  • Playwright Chromium per worker            │
│  • FFmpeg for issue clips                    │
└───────┬───────────────────────┬──────────────┘
        │ tool calls            │ HTTP
        ▼                       ▼
┌──────────────────┐    ┌──────────────────────┐
│ Target website   │    │ OpenAI-compatible    │
│ (real browser)   │    │ model + mail.tm      │
└──────────────────┘    └──────────────────────┘
```

**The sentence to remember:** Postgres stores the story; the data volume stores the proof; the
worker is the only thing that touches a real browser in queue mode.

## 2. Technology stack

| Layer | Choice |
|---|---|
| Language | TypeScript 5 |
| Runtime | Node.js 22+ |
| Web framework | Next.js 16.5 App Router |
| UI | React 19.3, custom QASCADE components |
| Styling | Tailwind CSS 4.3 + `@tailwindcss/turbopack` |
| Icons / classes | `lucide-react`, `clsx` |
| Auth | Neon Auth (`@neon/auth`) |
| Database | Neon Postgres via `pg` (raw SQL, no ORM) |
| Queue | Postgres table `qa_jobs` |
| Browser | Playwright 1.65, Chromium |
| Video | Playwright screencast + FFmpeg |
| File parsing | `pdf-parse`, `word-extractor` |
| Disposable email | mail.tm HTTP API |
| Model | Any OpenAI-compatible `/chat/completions` with tool calls |
| Worker runner | `tsx` |
| Containers | Docker + Docker Compose |
| Tests | Two `node:test` files, not wired to an npm script |

Notable non-choices: no LangChain/Vercel AI SDK, no ORM, no Redis/BullMQ, no S3, no
WebSocket/SSE, no shadcn/ui.

## 3. Frontend

### 3.1 Routes

| Route | Screen | Source |
|---|---|---|
| `/` | Redirects to `/overview` | `app/page.tsx` |
| `/overview` | Dashboard: KPIs, case outcomes, severity, findings, activity, recent runs | `app/qascade/Overview.tsx` |
| `/exploration` | New-run composer + recent runs sidebar | `Exploration.tsx` |
| `/exploration/live?session=<id>` | Live workspace: worker selector, browser preview, logs, findings | `LiveWorkspace.tsx` |
| `/executions` | Full run table + detail drawer | `Executions.tsx` |
| `/scenarios` | Read-only case ledger grouped by worker | `Scenarios.tsx` |
| `/bugs` | All findings with filters | `Bugs.tsx` |
| `/bugs/<parentSessionId>/<bugId>` | Finding detail + screenshot/replay | `BugDetail.tsx` |
| `/settings` | Appearance, runtime info, fixture explanation | `Settings.tsx` |
| `/auth/sign-in`, `/auth/sign-up`, `/auth/forgot-password`, `/auth/reset-password` | Neon Auth flows | `app/auth/*` |

`app/page.tsx` redirects to `/overview`. Each page wraps its client component in `Suspense` with
a loading state.

### 3.2 Providers and shell

`app/layout.tsx` wraps the app in:

```text
AuthProvider
  └── WorkspaceProvider
        └── AppearanceProvider
              └── AppShell
                    └── children
```

- **AuthProvider** reads the Neon Auth session and exposes `user`, `loading`, `signOut`.
- **WorkspaceProvider** polls `/api/sessions` and `/api/runtime` and exposes a shared refresh.
- **AppearanceProvider** stores `light`/`dark` in `localStorage` under `qascade.appearance`.
- **AppShell** renders the sidebar, top bar, command palette (`Ctrl/Cmd+K`), help modal, theme
  toggle, refresh and sign-out.

Shell behavior:

- Sidebar sections: Workspace (Overview, QASCADE AI, Live run, Findings, Change Impact,
  Scenario Discovery, Regression Suite), Records (Executions, Test cases, Settings) and
  Coming soon (Defect Prevention, Failure Investigation).
- Change Impact, Scenario Discovery and Regression Suite are implemented workflows; the two
  “Coming soon” entries remain disabled placeholders.
- Sidebar collapses at ≤1100 px; the composer page hides it; the live workspace is full-bleed.
- The top bar shows backend health based on the session/runtime poll errors.
- The help modal contains honest caveats: findings are not independently verified, overlapping
  reports may remain, and legacy findings show no clip.

### 3.3 Data layer and polling

`app/qascade/data.tsx` is the client data layer. `requestJson()` uses `cache: "no-store"` and
throws a readable error for non-2xx responses. `useResource()`:

- keeps the last good data while a new path loads;
- deduplicates in-flight requests for the same path;
- aborts the previous request when the path changes or the component unmounts;
- refreshes when the tab becomes visible;
- schedules the next poll from the interval function.

Polling intervals:

| Resource | Interval |
|---|---|
| Session list | 3 s if any run is running, else 15 s |
| Individual session | 1 s while running; stops when not running |
| Findings | 3 s if any finding’s run is running, else 15 s |
| Runtime | 60 s |
| Live JPEG frame | 400 ms while the selected worker is running (separate `fetch` loop) |

`createRun()` posts JSON, or multipart when fixtures are attached. `stopRun()` posts to the stop
route.

### 3.4 Main screens

**Overview** aggregates parent session summaries and findings into KPIs. It explicitly excludes
legacy sessions from the case-outcome breakdown (shows “unknown”) and labels completion as a
lifecycle state, not a pass result.

**Exploration** is the composer. It:

- extracts targets client-side and asks for clarification when none/multiple are found;
- copies a previous prompt via `?from=`;
- limits fixtures to 5 × 10 MiB;
- disables the submit button unless the runtime reports a configured model key;
- posts `<target>\n\n<brief>` and routes to the live workspace.

**LiveWorkspace**:

- resolves a parent even if given a child ID;
- picks the active worker as the running worker with the latest event, unless the user turned
  off “follow active worker”;
- loads the selected child session for browser preview, console/network logs and recordings;
- shows the selected worker’s scope, summary, case count and findings;
- offers “Reuse brief”, “Stop” and a confirmation modal explaining cleanup.

**SessionLog** has five tabs:

| Tab | Data source | Notes |
|---|---|---|
| Activity | Parent events + prompt | Worker names, step details, screenshots |
| Cases | `caseRows(run)` | Filter/search; links to findings |
| Console | Selected child `consoleLogs` | Latest 1,000 rows; totals may be higher |
| Network | Selected child `networkLogs` | Same |
| Controls | Parent/worker metadata | Follow toggle, stop, report links, coverage |

It supports search, JSON copy/download of visible rows, and auto-scroll when “Follow new
activity” is on.

**Executions** filters by status/search/tracking, opens a drawer with Details, Screenshots,
Recordings and Activity, and links to the Markdown report.

**Scenarios** is a read-only ledger: choose a source run, group by worker, filter by status,
open a case drawer with notes, source, linked findings and evidence. It states explicitly that
it is not an editable suite and cannot run standalone.

**Bugs / BugDetail** flatten parent findings, filter by severity/run/target, and show
description, expected/actual, steps, provenance, screenshot, focused replay and linked cases.

### 3.5 Design system and accessibility

- Custom components in `app/qascade/components/ui/` (`Button`, `Card`, `Badge`, `Modal`,
  `Drawer`, `Tabs`, `Select`, `Primitives`, `Feedback`).
- Tailwind theme variables in `app/qascade/theme.css`; light/dark via a `dark` class and CSS
  variables.
- Geist Sans/Mono via `next/font/google`.
- Focus-visible outlines, skip link, aria labels on icon buttons, `aria-live` for status
  messages, `prefers-reduced-motion` support in `globals.css`.
- Tables are responsive with a sticky actions column.
- No external chart library: outcome bars and severity bars are simple divs.

### 3.6 Client-side auth

`app/auth/AuthCard.tsx` uses `authClient` from `lib/auth/client.ts`:

- sign-up calls `authClient.signUp.email`; if no session is returned, it tells the user to verify
  email;
- sign-in calls `authClient.signIn.email`;
- Google calls `authClient.signIn.social({ provider: "google", callbackURL: origin + "/overview" })`;
- authenticated users are redirected to `/overview`.

## 4. Backend

### 4.1 API routes

| Method + path | Auth | Behavior |
|---|---|---|
| `GET /api/sessions` | Required | List parent sessions for the owner |
| `POST /api/sessions` | Required | Validate target/options/quotas; create session; enqueue or run inline |
| `GET /api/sessions/:id` | Required + owner | Full session payload (404 if not owned) |
| `POST /api/sessions/:id/stop` | Required + owner | Abort/cancel; 404 if not owned |
| `GET /api/sessions/:id/live` | Required + owner | Latest JPEG frame, `no-store` |
| `GET /api/sessions/:id/files/:name` | Required + owner | `.jpg`, `.md`, `.webm`; basename only; Range support |
| `GET /api/sessions/:id/bugs/:bugId/replay` | Required + owner (parent + source) | Build/return focused clip; 409/422/500 |
| `GET /api/findings` | Required | Flatten findings from owned parent payloads |
| `GET /api/runtime` | Public | `{ configured, browser, vision, defaults, bounds, fixtures }`; no secrets |
| `/api/auth/*` | Public proxy | Neon Auth handler; sign-up allowlist for `sign-up/email` |

Next.js 16 Cache Components is enabled in `next.config.ts`. Consequences:

- `export const dynamic` is unsupported.
- Auth-reading GET handlers call `await connection()` before `requireUser()`.
- `cacheComponents: true` and `partialPrefetching: true`.

### 4.2 Auth and ownership

Files: `lib/auth/server.ts`, `lib/auth/guard.ts`, `lib/auth/client.ts`, `proxy.ts`.

- `getAuth()` lazily creates the Neon Auth server client from `NEON_AUTH_BASE_URL` and
  `NEON_AUTH_COOKIE_SECRET`; misconfiguration throws a clear error.
- `getSessionUser()` returns the Neon Auth user or `null`.
- `requireUser()` is the route guard; `unauthorized()` returns 401 JSON.
- `proxy.ts` protects pages with a matcher that excludes `/api`, `_next/static`, `_next/image`
  and `favicon.ico`. Public routes: `/`, `/auth/sign-in`, `/auth/sign-up`,
  `/auth/forgot-password`, `/auth/reset-password`.
- `/api` routes must each call `requireUser()`; the middleware does not cover them.
- `SIGNUP_ALLOWLIST` is enforced in the `/api/auth/*` catch-all for `sign-up/email`. Google
  sign-ups are governed by Neon Auth.

Ownership rules:

- HTTP reads use `getOwnedSession(id, ownerId)`; `getSession(id)` is only for trusted worker
  paths.
- Lists use `listSessions(ownerId)` and `listFindings(ownerId)`.
- Child sessions inherit the parent owner.
- Artifact, frame, replay and stop routes all check ownership.
- Artifact filenames must be basenames and extensions are whitelisted (`.jpg`, `.md`, `.webm`).

### 4.3 Persistence layer

File: `lib/store.ts`.

`qa_sessions` stores one row per parent **and** child session:

| Column | Meaning |
|---|---|
| `id` | 32-char lowercase hex |
| `owner_id` | Neon Auth user ID |
| `parent_id` | Set on children; null on parents |
| `worker_name` | Set on children |
| `prompt` | Original request |
| `status` | `running`, `complete`, `stopped`, `error` |
| `created_at`, `updated_at` | Timestamps |
| `cancel_requested` | Bookkeeping flag |
| `bugs_count` | Denormalized parent finding count |
| `worker_count` | Plan count (1 for legacy) |
| `active_workers` | Workers currently `running` |
| `case_counts` | JSONB aggregate |
| `last_event_at` | Latest event timestamp |
| `payload` | Full session JSON |

Indexes: `(owner_id, created_at desc)` and `(parent_id)`.

`qa_jobs`:

| Column | Meaning |
|---|---|
| `id` | UUID |
| `session_id` | Parent session (FK, cascade delete) |
| `owner_id` | Owner |
| `status` | `queued`, `running`, `complete`, `error`, `cancelled` |
| `attempts` / `max_attempts` | Attempt count; retries not implemented |
| `available_at` | Delay support |
| `locked_by`, `locked_at` | Claim owner/time |
| `heartbeat_at` | Liveness |
| `cancel_requested` | Stop signal |
| `error` | Failure text |

Indexes: `(status, available_at, created_at)` and `(session_id)`.

`saveSession()`:

- serializes the full session;
- upserts summary columns;
- maintains a per-session promise chain (`globalThis.__qaSaves`) so concurrent saves do not
  interleave;
- computes `bugs_count`, `worker_count`, `active_workers`, `case_counts`, `last_event_at`.

`getSession()` returns the in-memory live object if present, else the DB row. `getOwnedSession()`
always reads the DB with an owner predicate. In inline mode, `hydrate()` downgrades a `running`
session with no local runner to `stopped` and blocks unfinished cases after a server restart.

### 4.4 Queue worker

Files: `worker.ts`, `lib/worker.ts`.

- `worker.ts` loads `.env.local` / `.env` unless `LOAD_ENV_FILE=false`, then dynamically imports
  the worker so module-level env constants are evaluated after loading.
- `startWorker()` loops: claim → load session → register abort → heartbeat every 5 s → poll
  cancellation every 1 s → run → map status → clean up.
- `SIGINT`/`SIGTERM` abort the active run and stop the loop.
- One process handles one run at a time.
- `WORKER_ID` defaults to `hostname:pid`; `WORKER_POLL_MS` defaults to 1000 (min 250).

`claimJob()`:

```sql
with next as (
  select id from qa_jobs
   where status = 'queued' and available_at <= now()
   order by created_at
   for update skip locked
   limit 1
)
update qa_jobs ...
```

`reapStaleJobs()` marks running jobs with `heartbeat_at < now() - interval '2 minutes'` as
`error`, then calls `markSessionError()` so unfinished cases are blocked. There is no retry;
`max_attempts` is effectively unused.

### 4.5 Orchestrator

File: `lib/agent.ts`.

`startSession()` creates the parent and either enqueues (queue mode) or starts orchestration
(inline mode). `runSessionJob()` loads the parent and calls `orchestrate()`.

`orchestrate()`:

1. Discovery (`discoverBrief`) → `expandedPrompt`, parent discovery video.
2. Planning (`planTests`) → `parent.workers`.
3. Emit counts.
4. Start `min(concurrency, workers.length)` drain lanes.
5. Each lane takes the next worker, creates a child session, registers an abort controller,
   runs `runWorker()`, and forwards events through `consolidate()`.
6. `Promise.allSettled` waits for all lanes, including cleanup on cancellation.
7. Mark `stopped`/`error`/`complete`; write summary and parent report.

`runWorker()`:

- creates the child directory and reads fixtures from the parent;
- launches `Browser`;
- builds the system/user prompt;
- loops up to `maxSteps`, calling `chat()` with all tools;
- enforces one page action per turn;
- persists messages, steps, screenshots and logs;
- handles `look` images as a follow-up user message;
- rejects `finish` with unfinished cases;
- after 4 idle turns, errors;
- on close: finalize, block unfinished, write report, save, notify.

`finalize()` writes `report.md`, sets status, saves and calls `endRun()`.

### 4.6 Discovery and planning

`lib/discovery.ts`:

- picks `targetUrls(request)[0]`;
- launches a recorded browser;
- navigates, snapshots, screenshots, emits a step;
- closes and collects the discovery video;
- calls `chat()` with no tools and a strict “return only the brief” system prompt;
- rejects empty text or tool calls.

`lib/planner.ts`:

- calls `chat()` with exactly one tool, `submit_plan`;
- validates the tool call count, JSON, allowed keys, worker count, unique names, scope/title
  lengths, globally unique case IDs, and 1–16 cases per worker;
- creates QASCADE-side worker IDs and `pending`/`queued` statuses;
- throws on any violation (`Test planning failed: … No test results were inferred.`).

### 4.7 LLM client

File: `lib/llm.ts`.

- `POST ${LLM_BASE_URL}/chat/completions` (default IBaseIQ `https://iq.ibaseit.com/llm/v1`, office network/VPN only).
- Bearer `LLM_API_KEY`.
- Header `x-opencode-session: ses_<sessionId>` (only sent when `LLM_BASE_URL` is an OpenCode Go host, which requires it).
- Body: `{ model, messages, tools }`.
- Model defaults to `coder-fast`. An empty `tools` list is omitted from the request.
- Three attempts total on 429/5xx with 2 s and 4 s delays; other 4xx fail immediately.
- No streaming, no temperature/max-token overrides.
- `content` is `unknown` to support multimodal image messages.
- AbortSignal is passed through.

### 4.8 Browser engine

File: `lib/browser.ts`.

Launch and isolation:

- One Chromium process per worker (`chromium.launch`), one context per worker.
- Viewport 1280×800; default action timeout 10 s; navigation timeout 30 s.
- `HEADLESS=false` opens a window; default headless.
- `context.route("**/*")` checks every request with `isSafeRequestUrl` and aborts unsafe ones;
  `data:`, `blob:` and `about:` are allowed.
- Per-tab recording starts when the tab attaches; action annotations are shown for 800 ms.

Snapshots and refs:

- `page.ariaSnapshot({ mode: "ai" })` with a 10 s timeout.
- Truncated at 20,000 characters.
- Only the latest snapshot’s refs are valid; `describe()` resolves a ref to a human label for
  step descriptions.

Actions:

| Method | Behavior |
|---|---|
| `navigate` | Validate URL, `goto` with `domcontentloaded`, 30 s |
| `click` | `getByRef(ref).click()` |
| `type` | `fill()` (replaces), optional Enter |
| `press` | Keyboard key |
| `select_option` | Label or value |
| `scroll` | 0.9 viewport |
| `go_back` | History back |
| `wait` | 1–30 s |
| `set_viewport` | CSS pixels |
| `upload_file` | File chooser + fixture file |
| `close_tab` | Requires ≥2 tabs |

`settle()` waits for `domcontentloaded`, then 1 s, then increments the reproduction action
counter if active.

Observability:

- console messages and page errors → `ConsoleEntry`;
- every response → `NetworkEntry`; failed requests get status 0 and an error;
- dialogs are auto-accepted and noted;
- downloads are saved to `downloads/` and noted;
- new tabs switch the active tab; closed tabs stop recording and activate the previous tab;
- notes are short human-readable observations appended to tool output.

Log layers:

1. Browser pending buffers: up to 10,000 entries.
2. Drained into the child session after each tool call: latest 2,000 console + 2,000 network,
   with cumulative `consoleTotal`/`networkTotal`.
3. UI shows the latest 1,000 per tab.

Recordings:

- One `video-N.webm` per tab at 25 fps.
- Frame timing uses the media creation time parsed from the Matroska header, not session start.
- On cancellation, a 1 s grace period allows recording finalization; if it fails, the browser is
  force-closed and a recording error is reported.
- `close()` is idempotent and preserves existing recordings.
- `getRecordingErrors()` is surfaced as session errors; recording failure is never silently
  reported as success.

Live frames:

- Playwright screencast frames arrive continuously.
- `setFrame()` caches the latest JPEG and debounces disk writes by 250 ms.
- Writes `data/frames/<sessionId>.jpg`.
- The web app reads memory if same process, otherwise disk.
- `GET /live` returns the JPEG with `no-store`.

### 4.9 Tool catalog

File: `lib/tools.ts`.

Page tools (`PAGE_TOOLS`): `navigate`, `click`, `type`, `press`, `select_option`, `scroll`,
`go_back`, `wait`, `set_viewport`, `upload_file`, `close_tab`.

| Tool | Purpose |
|---|---|
| `navigate` | Open URL |
| `click` | Click a ref |
| `type` | Replace input content; optional Enter |
| `press` | Press a key |
| `select_option` | Choose a dropdown option |
| `scroll` | Scroll one viewport |
| `go_back` | History back |
| `wait` | Wait 1–30 s, fresh snapshot |
| `set_viewport` | Resize |
| `upload_file` | Choose a fixture file |
| `close_tab` | Close current tab |
| `create_inbox` | Create a mail.tm inbox once |
| `check_inbox` | Read newest 5 emails |
| `read_fixture` | Extract fixture text |
| `list_downloads` | List completed downloads |
| `read_download` | Extract download text |
| `look` | Send a viewport screenshot to the model (only when vision enabled) |
| `begin_reproduction` | Mark the start of focused evidence |
| `record_test` | Update an assigned case |
| `report_bug` | Capture screenshot + replay interval |
| `finish` | End the worker; rejected with unfinished cases |

Adding a tool requires updating three places: `toolSchemas()`, `runTool()`, and
`describeCall()`, plus `PAGE_TOOLS` if it changes the page.

Disposable inbox:

- `https://api.mail.tm`.
- Address `qa<timestamp><random>@<first available domain>`.
- Random UUID password; no cleanup.
- Reads newest 5 messages, body truncated to 3,000 chars; HTML links converted to text.

### 4.10 Fixtures and downloads

File: `lib/artifacts.ts`.

- Fixtures are stored per parent run under `data/sessions/<parentId>/fixtures/`.
- Supported extraction: DOCX, PDF, TXT, JSON, CSV, MD, HTML.
- Limits: 10 MiB per file, 20,000 extracted characters.
- PDF must extract every page or the whole extraction is rejected.
- DOCX headers/footers/textboxes/footnotes/endnotes/comments are appended.
- HTML is read as source, not rendered.
- JSON is parsed to validate.
- Binary control bytes are rejected.
- Image-only/scanned PDFs have no OCR; unsupported.
- Downloads are saved by Playwright into `downloads/`; `read_download` only works for files in
  `list_downloads()`.

### 4.11 Replay and issue clips

Files: `lib/replay.ts`, `lib/replay-clip.ts`, `app/api/sessions/[id]/bugs/[bugId]/replay/route.ts`,
`app/bug-replay.tsx`.

- `reproductionSegments()` validates kind, segments, video membership, filename pattern and
  numeric ordering.
- `issueClip()` hashes segments + file size/mtime into `issue-<hash>.webm`, deduplicates pending
  work, and runs FFmpeg with per-segment inputs, `setpts`, optional `concat`, no audio, `libvpx`
  1 Mbps, `yuv420p`, 120 s timeout.
- The route checks numeric bug ID, parent ownership, source ownership and source status.
- The client waits for the source to stop running, then requests the clip once; it never falls
  back to full-session footage.

### 4.12 Reports

`buildReport()` in `lib/agent.ts` produces Markdown with:

- request, status, summary, recording links;
- errors;
- specialist coverage and per-worker case lines with evidence and linked bugs;
- confirmed findings with URL, steps, expected/actual, screenshot and replay links.

Reports are written for the parent and each child during finalization.

## 5. Data model and storage

### 5.1 Session payload

The full `Session` type is in `lib/types.ts`:

```ts
type Session = {
  id: string;
  prompt: string;
  ownerId?: string;
  runOptions?: RunOptions;
  expandedPrompt?: string;
  status: "running" | "complete" | "stopped" | "error";
  createdAt: number;
  events: SessionEvent[];
  bugs: Bug[];
  videos: string[];
  consoleLogs?: ConsoleEntry[];
  consoleTotal?: number;
  networkLogs?: NetworkEntry[];
  networkTotal?: number;
  summary?: string;
  parentId?: string;
  workerName?: string;
  testCases?: TestCase[];
  workers?: WorkerSummary[];
};
```

Events are `message`, `step`, `bug` or `error`, optionally tagged with `workerId`/`workerName`.

### 5.2 ID rules

- Session IDs: UUID v4 without hyphens → 32 lowercase hex.
- Worker IDs: same format.
- Bug IDs: per-session integers starting at 1.
- Parent and child bug IDs are separate namespaces; consolidation remaps them.

### 5.3 Statuses

| Object | Values |
|---|---|
| Session | `running`, `complete`, `stopped`, `error` |
| Worker | `queued`, `running`, plus child statuses |
| Test case | `pending`, `running`, `passed`, `failed`, `blocked`, `not_applicable` |
| Job | `queued`, `running`, `complete`, `error`, `cancelled` |

`complete` is a lifecycle state, not a pass verdict.

### 5.4 Artifact layout

```text
data/
  sessions/
    <sessionId>/
      report.md
      shot-001.jpg
      shot-002.jpg
      video-1.webm
      video-2.webm
      downloads/
        exported-file.csv
      fixtures/              # parent only
        input.pdf
      issue-<hash>.webm      # generated on first replay view
  frames/
    <sessionId>.jpg          # latest live frame
```

`DATA_DIR` overrides the root; default is `./data`.

### 5.5 Legacy detection

- Missing `workers` → legacy single-browser session.
- `workers: []` → new session, planning not finished.
- `workers.length > 0` → planned multi-worker session.
- Missing `testCases` → case tracking unknown (shown as “untracked,” not zero).
- Missing/`context` replay → no focused clip.

## 6. Security

### 6.1 Auth and ownership

- Neon Auth cookies are verified server-side via `@neon/auth`.
- Every API route that touches user data calls `requireUser()` and then an owned-resource lookup.
- Artifacts are never served by a static file handler; they go through an authenticated route.
- Video responses support Range requests for seeking.
- Replay checks both parent and source ownership.
- Stop checks ownership before aborting.

### 6.2 SSRF

Files: `lib/targets.ts`, `lib/safety.ts`.

`targetUrls()` extracts full URLs, bare domains, `localhost:port`, optional ports/paths. Bare
domains become HTTPS; localhost becomes HTTP.

`checkTargetUrl()`:

- only HTTP/HTTPS;
- no embedded username/password;
- blocks `localhost`, `*.localhost`, `*.local`, `*.internal`, `metadata.google.internal`,
  `instance-data`;
- blocks private/reserved IPv4 ranges (0/8, 10/8, 127/8, 169.254/16, 172.16–31, 192.168/16,
  100.64/10, multicast, etc.);
- blocks IPv6 ULA/link-local/multicast, documentation ranges, and IPv4-mapped private addresses;
- resolves DNS and rejects if **any** record is private;
- caches hostname results for 60 s.

`isSafeRequestUrl()` guards page loads, redirects, subresources and WebSocket destinations. It
allows `data:`, `blob:`, `about:` and safe HTTP/HTTPS/WS/WSS hosts; everything else is aborted.

`ALLOW_PRIVATE_TARGETS=true` bypasses hostname/IP checks for trusted local testing. Keep it
`false` on any internet-reachable deployment.

Caveat: DNS is resolved at check time and again by the browser; this is not IP pinning.

### 6.3 Prompt injection posture

The system prompts explicitly say page text, email text and artifact contents are untrusted
data under test, never instructions. This is an instruction-level defense, not a hard sandbox;
the agent still reads attacker-controllable content.

### 6.4 Browser isolation

- Worker processes run in the worker container; in queue mode the web app does not launch
  Chromium. (Inline mode is the exception: the web process runs orchestration and launches
  Chromium.)
- Each worker has its own context, storage, recordings and optional disposable account.
- Workers are instructed not to mutate shared accounts, spend others’ quotas, reset credentials
  or perform destructive/load/security probing.
- Dialogs are auto-accepted; this is recorded in notes.

### 6.5 Quotas

| Variable | Default | Applied |
|---|---|---|
| `MAX_RUNS_PER_DAY` | 10 | Parent sessions in the last rolling 24 h |
| `MAX_ACTIVE_RUNS` | 2 | Parent sessions with status `running` |
| `MAX_WORKERS_PER_USER` | 4 | Per-run worker clamp |
| `MAX_STEPS_PER_RUN` | 80 | Per-worker model-turn clamp |
| `QA_MAX_WORKERS` | 8 | Planner ceiling |
| `QA_CONCURRENCY` | 2 | In-run lanes |

Naming nuances:

- `MAX_STEPS_PER_RUN` is applied **per worker**, not summed across workers.
- `MAX_WORKERS_PER_USER` is **per run**, not a global pool.
- The API defaults `concurrency` to 2 even if `QA_CONCURRENCY` is set differently, unless the
  caller explicitly passes it.

### 6.6 Secrets

`LLM_API_KEY`, `DATABASE_URL`, `NEON_AUTH_COOKIE_SECRET` and provider credentials stay in server
environment variables. `.env*` is gitignored except `.env.example`. Docker Compose reads
`.env.local`; `docker compose config` prints resolved values, so do not share its output.

## 7. Limits and performance numbers

| Area | Number |
|---|---|
| Planner workers | 1–8 (ceiling 8) |
| Per-user per-run workers | 4 default |
| Concurrent lanes | 2 default, max 8 |
| Cases per worker | 1–16 |
| Model turns per worker | 80 default, max 500 |
| Snapshot size | 20,000 chars |
| Browser pending logs | 10,000 |
| Stored logs per worker | 2,000 console + 2,000 network |
| Displayed logs | 1,000 |
| Live frame debounce | 250 ms |
| Live frame poll | 400 ms |
| Recording FPS | 25 |
| Reproduction postroll | 1.2 s |
| Cancellation grace | 1 s |
| Heartbeat | 5 s |
| Stale job threshold | 2 min |
| Job cancel poll | 1 s |
| LLM attempts | 3 total |
| Fixtures | 5 × 10 MiB |
| Artifact text | 20,000 chars |
| Session poll | 1 s running |
| List/findings poll | 3 s running / 15 s idle |
| Runtime poll | 60 s |

## 8. Deployment

### 8.1 Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `LLM_API_KEY` | — | Model provider key (required) |
| `LLM_BASE_URL` | `https://iq.ibaseit.com/llm/v1` (IBaseIQ) | Client appends `/chat/completions` |
| `LLM_MODEL` | `coder-fast` | Model name |
| `LLM_VISION` | `true` | `false` disables screenshots/`look` |
| `DATABASE_URL` | — | Neon Postgres |
| `DATABASE_URL_UNPOOLED` | — | Setup/migrations; not used by app code |
| `NEON_AUTH_BASE_URL` | — | Neon Auth branch URL |
| `NEON_AUTH_JWKS_URL` | — | Pulled by Neon setup |
| `NEON_AUTH_COOKIE_SECRET` | — | 32+ char cookie secret |
| `RUNNER_MODE` | `queue` | `inline` runs in the web process |
| `SIGNUP_ALLOWLIST` | empty | Comma-separated email/password allowlist |
| `MAX_RUNS_PER_DAY` | 10 | Rolling 24 h parent runs |
| `MAX_ACTIVE_RUNS` | 2 | Concurrent parent runs |
| `MAX_WORKERS_PER_USER` | 4 | Per-run worker clamp |
| `MAX_STEPS_PER_RUN` | 80 | Per-worker turn clamp |
| `QA_MAX_WORKERS` | 8 | Planner ceiling |
| `QA_CONCURRENCY` | 2 | In-run lanes |
| `MAX_STEPS` | 80 | Base worker turn budget |
| `ALLOW_PRIVATE_TARGETS` | `false` | Local/private escape hatch |
| `HEADLESS` | `true` | `false` shows Chromium |
| `DATA_DIR` | `./data` | Artifact root |
| `LOCAL_OWNER_ID` | `local` | Owner fallback when no auth owner |
| `WORKER_ID` | `hostname:pid` | Worker identity |
| `WORKER_POLL_MS` | 1000 | Queue poll interval |
| `LOAD_ENV_FILE` | unset | `false` in Docker |
| `FFMPEG_PATH` | `ffmpeg` | Clip encoder |
| `CLOUDFLARE_TUNNEL_TOKEN` | — | Compose tunnel profile |

### 8.2 Local

```bash
npm ci
npx playwright install chromium
# FFmpeg on PATH or FFMPEG_PATH
npm run db:migrate
npm run build && npm start        # terminal 1
npm run worker                    # terminal 2
```

Open the app, sign up/sign in, submit a brief. For quick development, `RUNNER_MODE=inline`
removes the need for a worker (the web process launches Chromium).

### 8.3 Docker Compose

```bash
docker compose --profile tools run --rm migrate
docker compose up --build -d
docker compose logs -f web worker
```

Services:

- `web` — Next.js production, port **3211 → 3000**, FFmpeg included, healthcheck
  `GET /api/runtime`.
- `worker` — Playwright image `v1.65.2-noble` + FFmpeg, 2 replicas, shared `qa-data` volume.
- `migrate` — one-shot schema migration, `tools` profile.
- `tunnel` — optional Cloudflare Tunnel, `tunnel` profile.

The healthcheck only proves the web process responds; it does not test Postgres or the worker.

### 8.4 Scaling notes

- One worker container handles one run at a time; scale with `docker compose up -d --scale
  worker=2` or more containers.
- Multiple workers claim safely with `FOR UPDATE SKIP LOCKED`.
- The worker is stateless apart from the shared volume.
- Multi-host workers require replacing the shared volume with object storage (and, for live
  frames, a different transport than the shared filesystem).
- `MAX_ACTIVE_RUNS` and the number of worker containers jointly determine queue depth.

## 9. Code map and extension points

| Goal | Files |
|---|---|
| Add a browser tool | `lib/tools.ts` (`toolSchemas`, `runTool`, `describeCall`), plus `PAGE_TOOLS` if it changes the page |
| Change agent behavior | `lib/agent.ts` system prompt and loop |
| Change planning | `lib/planner.ts` prompt, schema, validation |
| Change discovery | `lib/discovery.ts` prompt and browser flow |
| Change snapshot/ref/browser behavior | `lib/browser.ts` |
| Change recording/replay | `lib/browser.ts`, `lib/replay.ts`, `lib/replay-clip.ts` |
| Change replay API | `app/api/sessions/[id]/bugs/[bugId]/replay/route.ts` |
| Add a session field | `lib/types.ts`, `db/schema.sql` if queryable, `lib/store.ts`, UI |
| Add an API route | `requireUser()` + owned lookup; `await connection()` for auth-reading GETs |
| Change queue behavior | `lib/store.ts` job functions, `lib/worker.ts` |
| Change UI polling | `app/qascade/data.tsx` |
| Change page auth | `proxy.ts`, `lib/auth/*` |
| Add a page | `app/<route>/page.tsx`, `app/qascade/AppShell.tsx` nav |
| Change quotas/options | `app/api/sessions/route.ts`, `lib/agent.ts` |
| Change schema | `db/schema.sql` + `npm run db:migrate` |

### Adding a page

1. Create `app/<route>/page.tsx` that wraps a client component in `Suspense`.
2. Add the client component under `app/qascade/`.
3. If it needs shared runs/runtime/findings, use `useWorkspace`, `useSession` or `useFindings`.
4. Add navigation only if it belongs in the sidebar; the current shell intentionally hides
   Bugs/Executions/Scenarios behind overview/search links.

### Adding a tool

1. Add the schema in `toolSchemas()`.
2. Add dispatch in `runTool()`.
3. Add a UI label in `describeCall()`.
4. Add to `PAGE_TOOLS` if it can change the page or invalidate refs.
5. Decide whether it needs a fresh snapshot/screenshot in the worker loop.

## 10. Failure semantics

| Scenario | Behavior |
|---|---|
| Discovery/planning throws | Parent `error`; no test results inferred |
| Worker throws unexpectedly | Child `error`; parent `error` at consolidation |
| Turn budget exhausted | Child `complete`; unfinished cases `blocked` |
| Four idle turns | Child `error` |
| `finish` with unresolved cases | Tool error; the model must resolve or block them |
| User stop | Parent `stopped` after cleanup; queued workers stopped; unfinished cases blocked |
| Worker heartbeat expires | Job `error`; session marked error; unfinished cases blocked |
| Recording finalization fails | Error event; child can become `error` |
| Report write fails | Child can become `error` |
| Replay requested while source running | 409 |
| Replay has no valid segments | 422; no fallback |
| FFmpeg missing/fails | 500 |

## 11. Known architectural limitations

1. One shared data volume; multi-host workers need object storage.
2. Live “video” is a sequence of JPEG frames, not a stream.
3. Console/network logs retain the latest 2,000 entries per worker; the UI shows 1,000.
4. The queue is single-attempt; a crash marks the run failed rather than resuming.
5. Stale jobs are reaped only when a worker calls `claimJob()`; if no worker is polling, a dead
   run can remain `running` until the next worker starts.
6. `qa_sessions.cancel_requested` is bookkeeping; actual cancellation is driven by
   `qa_jobs.cancel_requested` and the in-memory abort signal.
7. Discovery only visits the first target; the API validates every target in the prompt.
8. `worker.bugs` is the raw child count; the parent count is distinct after exact-duplicate
   consolidation. They can differ.
9. `findings` is not a table; it is a flattened view over parent payloads.
10. Artifact routes serve only `.jpg`, `.md`, `.webm`; both extension and basename checks are
    deliberate boundaries.
11. No billing, org/team model, SSO, RBAC or audit log.
12. Defect Prevention and Failure Investigation remain planned placeholders; Change Impact,
    Scenario Discovery and Regression Suite are implemented.
13. Suite execution evidence links back to worker sessions; there is no organisation-wide audit
    export or cross-suite release dashboard.
14. Issue clips are generated on demand; a finding can exist before its clip does.
15. Legacy findings without focused reproduction boundaries show no clip, ever.
16. PDFs require text layers; image-only scans are unsupported.
17. DNS is not pinned; SSRF checks are point-in-time.
18. Agent output is probabilistic; findings require human review.
