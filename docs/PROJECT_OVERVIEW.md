# QASCADE — Complete Product & Engineering Overview

> **What this document is:** a single, end-to-end explanation of what QASCADE is, the problem it solves, how the system is designed, every major tool and technology used, how the four product workflows operate, and what a user actually does in the web app.
>
> **Source of truth:** the repository at commit `e5e0794` (QASCADE-Backend), read directly from the code, schema, tests and product docs.
>
> **Audience:** founders, engineers, designers, QA leads, and anyone who needs a clear mental model of the product without reading ~8,000 lines of source.

---

## Table of contents

1. [Executive summary](#1-executive-summary)
2. [The problem statement](#2-the-problem-statement)
3. [How we solved it (problem → mechanism)](#3-how-we-solved-it-problem--mechanism)
4. [What QASCADE is, in one diagram](#4-what-qascade-is-in-one-diagram)
5. [System architecture](#5-system-architecture)
6. [Technology stack and every tool used](#6-technology-stack-and-every-tool-used)
7. [Data model](#7-data-model)
8. [The core test-run engine](#8-the-core-test-run-engine)
9. [Agent tools, evidence and replay](#9-agent-tools-evidence-and-replay)
10. [Safety, isolation and ownership](#10-safety-isolation-and-ownership)
11. [Workflow 1 — Scenario Discovery](#11-workflow-1--scenario-discovery)
12. [Workflow 2 — Regression Suites](#12-workflow-2--regression-suites)
13. [Workflow 3 — Change Impact (GitHub PRs)](#13-workflow-3--change-impact-github-prs)
14. [Integrations](#14-integrations)
15. [Frontend, design system and UX](#15-frontend-design-system-and-ux)
16. [The user journey, screen by screen](#16-the-user-journey-screen-by-screen)
17. [API surface](#17-api-surface)
18. [Configuration and deployment](#18-configuration-and-deployment)
19. [Testing and verification](#19-testing-and-verification)
20. [Key design decisions and trade-offs](#20-key-design-decisions-and-trade-offs)
21. [Honest limitations and non-goals](#21-honest-limitations-and-non-goals)
22. [Repository map](#22-repository-map)
23. [Glossary](#23-glossary)

---

## 1. Executive summary

**QASCADE is an AI browser-testing workspace.** A signed-in user writes a plain-English testing brief with a target URL, and QASCADE sends task-specific AI agents into real Chromium browsers to execute the work. Agents record test-case outcomes, console/network logs, screenshots and video; they report findings only with evidence. The user can watch everything live, steer agents mid-run, review findings with focused reproduction clips, and turn reviewed knowledge into repeatable regression checks.

Around that core, the product has grown into a **QA memory and automation system** with four workflows:

| Workflow | Question it answers |
|---|---|
| **Autonomous test run** | “Does this application work for the journey I described?” |
| **Scenario Discovery** | “What journeys and states actually exist here, and which should we test?” |
| **Regression Suite** | “Run our approved checks again — manually, on a schedule, or from CI.” |
| **Change Impact** | “This pull request changed code; which existing checks must we re-run?” |

The product is deliberately **evidence-first and verdict-conservative**. A completed run is not a pass. A blocked, missing or unverified case is never counted as a pass. Discovery is not coverage. A dependency graph is not runtime coverage. A PR comparison is not causal proof. This is encoded in the code and repeated throughout the UI.

**Stack in one line:** Next.js 16 (App Router) + React 19 + TypeScript + Tailwind 4 + shadcn/ui on the web; Neon Postgres + Neon Auth for state and identity; a separate Node/Playwright/FFmpeg worker process claiming jobs from a Postgres queue; any OpenAI-compatible model endpoint for discovery, planning and browser tool calls; S3-less artifacts on a shared Docker volume.

---

## 2. The problem statement

### 2.1 The testing gap

Modern web teams ship quickly, but verifying user journeys is still expensive and inconsistent:

1. **Manual exploratory QA does not scale.** A good tester explores hundreds of states, but each release repeats the same journeys and the same mistakes. Coverage depends on who is available and how tired they are.
2. **Scripted end-to-end tests are brittle and slow to write.** Selectors break, setup is duplicated, and a test suite can take weeks to build before it catches its first real bug. They also only test what someone imagined in advance.
3. **LLM “browser agents” are impressive but untrustworthy.** A model can claim “checkout works” after one click. Without a hard evidence contract, an AI QA tool produces confident fiction: invented passes, invented bugs, and no reproducible trail.
4. **Bug evidence is lost.** A failed assertion in CI gives a stack trace, not a video of the failure. A tester’s screenshot lives in a chat thread. Reproducing the bug starts from zero.
5. **Reviewers have no idea what to re-test in a PR.** Code changes touch modules, not test names. Teams either run everything (slow) or guess (risky).
6. **New or undocumented products have no test map.** Before you can test a flow, you have to discover it. Manual crawls are incomplete, and generated test ideas are often detached from the UI that actually exists.
7. **Automation governance is missing.** Once tests exist, teams need stable IDs, versioned definitions, immutable run snapshots, idempotent CI triggers, and honest pass/fail semantics — not just a “run” button.

### 2.2 Who the product is for

- **QA engineers and test leads** who want exploratory coverage without writing selectors.
- **Product teams and founders** who need a repeatable smoke/regression contract but have no dedicated automation team.
- **Developers reviewing pull requests** who need to know which user journeys a change can affect.
- **Private-beta operators** (the current mode) running an invite-only workspace on their own infrastructure.

### 2.3 Product constraints the design respects

- The agent operates on **real websites** and can submit forms. It must be limited to authorized targets, use disposable/non-production accounts, and never perform purchases, destructive actions, security probes, quota exhaustion or load testing.
- Page text, emails, file contents and PR text are **untrusted input**, never instructions.
- Test-account passwords must **never reach the model** and must not outlive the run.
- A run can be long and expensive, so work must be **bounded** (turns, workers, tokens, time), **cancellable**, and **observable**.
- AI output is probabilistic, so the system must be **honest about uncertainty** rather than optimizing for green dashboards.

---

## 3. How we solved it (problem → mechanism)

| Problem | QASCADE mechanism |
|---|---|
| Manual exploration is slow | Discovery-informed brief → task-derived agent team → parallel worker lanes with independent browsers |
| LLM agents invent results | Strict tool contracts, `record_test` requires observed evidence, failed cases require a confirmed bug ID, blocked ≠ passed, no fixed pass count |
| Scripted tests are brittle | Agents plan from the actual page snapshot at run time; no hardcoded selectors; refs are re-read every turn |
| Clicks break because refs go stale | Only one page action per model turn; every action returns a fresh ARIA snapshot; deferred actions must be re-requested |
| Bugs are hard to reproduce | `begin_reproduction` + real actions + `report_bug` → focused per-tab video clip encoded by FFmpeg; full-session footage is never substituted |
| Passwords leak into prompts/logs | Password placeholder, server-side substitution, AES-256-GCM storage, redaction across snapshots/events/logs/inbox, deletion at run end |
| One run blocks the server | Postgres job queue (`qa_jobs`) with `FOR UPDATE SKIP LOCKED`, heartbeats, cancellation polling, stale-job reaping |
| Unknown products have no test map | Bounded, policy-restricted browser exploration builds an evidence-linked state/transition graph and proposes reviewable scenario candidates |
| Test knowledge dies with a run | Regression Suites: stable `RS-…` IDs, versioned definitions, immutable execution snapshots, saved fixtures, saved accounts |
| CI needs a trustworthy gate | Suite-scoped Bearer token, idempotent `requestKey`, poll by execution ID, only a full-suite `passed` result is a passing gate |
| PR review lacks test selection | GitHub OAuth → immutable base/head source snapshot → TypeScript import graph → semantic LLM selection grounded in prior case evidence → required reruns |
| Teams can’t see what the AI did | Live browser frames, per-agent activity/cases/inbox/console/network tabs, recordings, screenshots, Markdown reports, Jira filing |

---

## 4. What QASCADE is, in one diagram

```
                          ┌────────────────────────────────────────────┐
                          │              Next.js 16 web app            │
                          │  UI (shadcn)  ·  API routes  ·  Neon Auth  │
                          └───────┬───────────────┬────────────────────┘
                                  │               │
                     reads/writes │               │ enqueue job
                                  ▼               ▼
                     ┌──────────────────┐   ┌──────────────────┐
                     │  Neon Postgres   │   │  qa_jobs queue   │
                     │ sessions, cases, │   │ SKIP LOCKED      │
                     │ findings, suites │   └────────┬─────────┘
                     │ discovery, PRs   │            │ claim
                     └────────┬─────────┘            ▼
                              │            ┌───────────────────────┐
                              │  artifacts │  Worker process(es)   │
                              │  metadata  │  Playwright Chromium  │
                              ▼            │  FFmpeg · mail.tm     │
                     ┌──────────────────┐  └──────────┬────────────┘
                     │ shared data/     │◄────────────┘ writes
                     │ volume           │   screenshots, video,
                     │ screenshots,     │   reports, frames,
                     │ webm, report.md  │   downloads, fixtures
                     └──────────────────┘
                              │
                              ▼
                 OpenAI-compatible LLM endpoint
                 (discovery, planning, browser tools,
                  scenario synthesis, PR test selection)
```

**Two processes, one product:**

- **Web process** — serves the UI and API, enforces auth/ownership/quotas, talks to Postgres, enqueues runs, serves artifacts. It never launches Chromium.
- **Worker process** — claims jobs, runs Playwright, calls the model, writes artifacts, reports status. It can run as one process, multiple containers, or inline inside the web process for local development (`RUNNER_MODE=inline`).

---

## 5. System architecture

### 5.1 The request lifecycle (queue mode)

1. The browser calls `POST /api/sessions` with a brief, optional run options, optional fixtures and optional test-account credentials.
2. `requireUser()` resolves the Neon Auth session. Ownership is taken from the session, never from client input.
3. `startOwnedRun()` validates the request:
   - the prompt is nonempty and contains at least one target;
   - every target passes the SSRF/private-network policy;
   - options are integers inside server bounds;
   - credentials parse and the optional login URL is safe;
   - `LLM_API_KEY` exists;
   - per-user daily-run, active-run, worker and step limits are not exceeded.
4. `startSession()` creates the parent session row (`qa_sessions`), stores fixtures under `data/sessions/<id>/fixtures/`, encrypts credentials into `qa_run_credentials`, and inserts a `qa_jobs` row.
5. A worker calls `claimJob()` — a single SQL statement using `FOR UPDATE SKIP LOCKED` — then starts a **5-second heartbeat** and a **1-second cancellation poll**.
6. `runSessionJob()` runs orchestration:
   - initial browser discovery and an LLM-expanded brief (skipped for approved-plan runs);
   - structured planning (`submit_plan`) or approved-plan worker assignment;
   - bounded worker lanes with independent child sessions, browsers and artifacts;
   - evidence consolidation and the run-level Markdown report.
7. The UI polls `GET /api/sessions` (3 s while any run is running, 15 s idle), `GET /api/sessions/<id>` (1 s while running), and live frames from `GET /api/sessions/<id>/live`.
8. On completion, the job is marked `complete`, `error` or `cancelled`. The session stays queryable forever; artifacts stay on disk; the worker slot is released.

### 5.2 Why a database queue

The queue is deliberately small and durable:

- **Durability:** a worker crash does not lose the run; the job is still in Postgres.
- **Back-pressure:** `MAX_ACTIVE_RUNS`, `MAX_RUNS_PER_DAY` and `QA_CONCURRENCY` bound spend.
- **Cancellation:** `stopSession()` sets `qa_sessions.cancel_requested` and `qa_jobs.cancel_requested`; the worker polls and aborts the signal, which propagates into Playwright, model calls and mailbox requests.
- **Stale recovery:** a running job with a heartbeat older than **2 minutes** is marked `error`; unfinished cases become `blocked`, never passed.
- **No duplicate claims:** `FOR UPDATE SKIP LOCKED` lets multiple workers poll safely.
- **Two worker replicas** are configured in Docker Compose. They are concurrent run slots; one run may still plan multiple internal workers.

### 5.3 Runtime modes

| Mode | Behavior | Use |
|---|---|---|
| `queue` (default) | Web enqueues; a separate worker claims and executes | Docker / production / multi-user |
| `inline` | Web process registers the run and orchestrates in-process | Fast local development; on restart, orphaned `running` sessions are downgraded to `stopped` and cases blocked |

### 5.4 Storage split

- **Postgres** — accounts, sessions, jobs, guidance, encrypted credentials, Jira links, suites, executions, schedules, CI tokens, discoveries, PR analyses. Large domain objects are stored as `jsonb` payloads, with projected columns for listing/filtering.
- **Filesystem / Docker volume** — screenshots (`shot-NNN.jpg`), per-tab recordings (`video-N.webm`), live frames (`frames/<session>.jpg`), `report.md`, uploaded fixtures, downloads, and regression-suite fixture blobs. Files are served only through authenticated, ownership-checked routes with an extension whitelist (`.jpg`, `.md`, `.webm`).
- **Neon Auth** — user identity and sessions. The app does not store passwords.
- **Browser memory** — the running session object lives in a process-local map for speed; persistence happens after each meaningful change.

---

## 6. Technology stack and every tool used

### 6.1 Runtime and frameworks

| Technology | Version / source | Role |
|---|---|---|
| Next.js | 16.5.0, App Router, Cache Components enabled | Web UI + API routes; RSC by default, client components for interactive screens |
| React | 19.3.1 | UI rendering |
| TypeScript | 5.x | Type safety across app, lib and tests |
| Node.js | 22+ | Web and worker runtime |
| Tailwind CSS | 4.3.3 (`@tailwindcss/turbopack`) | Styling |
| shadcn/ui | new-york style, `components.json` | Accessible component layer |
| Radix UI | 1.8.x | Dialog, dropdown, tabs, tooltip, select, checkbox, collapsible, etc. |
| lucide-react | 1.88.x | Icon system |
| sonner | 2.0.x | Toast notifications |
| cmdk | 1.1.x | Ctrl/Cmd-K command palette |
| class-variance-authority + clsx + cn | — | Variant styling and class merging |
| Geist / Geist Mono | `next/font/google` | Typography |

### 6.2 Data, identity and infrastructure

| Technology | Role |
|---|---|
| **Neon Postgres** | Durable state; pooled `pg` connection (max 6 clients, keep-alive, idle-error handler) |
| **Neon Auth** (`@neon/auth` 0.8.2) | Email/password + Google sign-in, cookie sessions, password reset, middleware-based page protection |
| **Postgres-backed queue** | `qa_jobs`, claim/heartbeat/cancel/stale-reap |
| **Docker + Compose** | Web image (Node 22 slim + FFmpeg), worker image (Playwright 1.65.2 noble + FFmpeg), shared `qa-data` volume |
| **Cloudflare Tunnel (optional profile)** | Expose a locally hosted private beta without opening ports |

### 6.3 Browser, media and files

| Technology | Role |
|---|---|
| **Playwright 1.65.2** | Chromium automation, ARIA snapshots, screencast recording, downloads, multi-tab handling |
| **Chromium** | One isolated browser context per worker |
| **FFmpeg** | Encodes focused bug clips from recorded intervals (1 Mbps VP8 WebM, 25 fps, yuv420p) |
| **Playwright screencast API** | Per-tab video at 25 fps with action annotations |
| **pdf-parse 1.1.1** | Extracts text from uploaded PDFs; PDF.js eval disabled |
| **word-extractor** | Extracts DOCX body, headers, footers, textboxes, notes and comments |
| **mail.tm** | Disposable inboxes for email-verified sign-up flows |

### 6.4 AI and protocol layers

| Technology | Role |
|---|---|
| **OpenAI-compatible `/chat/completions`** | Default base `https://iq.ibaseit.com/llm/v1` (IBaseIQ, office network/VPN), default model `coder-fast`; any provider/model supporting tool calls works |
| **Strict JSON-schema tool calls** | Planner (`submit_plan`), impact selector (`submit_impact_plan`), scenario synthesis (`propose_scenarios`), browser tools |
| **`x-opencode-session` header** | Sent only to OpenCode Go hosts, which require it; carries the session id |
| **TypeScript compiler API** | Parses JS/TS imports for the dependency impact graph (no code executed) |
| **GitHub REST API v3** | OAuth, repositories, pull requests, changed files, git trees/blobs, deployments |
| **Jira Cloud REST API v3** | Files findings as issues in Atlassian Document Format (ADF) |
| **SSE-like polling** | The UI polls; there is no WebSocket/Redis dependency |

### 6.5 Testing and developer tooling

| Tool | Role |
|---|---|
| `node:test` + `node:assert/strict` + `tsx` | 19 unit-test files covering scenario model/service, suite model/service/automation/secrets, impact graph/selector/comparison/HTTP, GitHub, replay, run-start, approved execution, browser scenario policy |
| `next build` | TypeScript + production build gate |
| `scripts/migrate.mjs` | Applies `db/schema.sql` in a transaction |

---

## 7. Data model

### 7.1 Tables

| Table | Purpose | Key fields |
|---|---|---|
| `qa_sessions` | Parent runs and child worker sessions | `id`, `owner_id`, `parent_id`, `worker_name`, `prompt`, `status`, `cancel_requested`, counts, `case_counts`, `last_event_at`, token usage, `payload jsonb` |
| `qa_jobs` | Queue | `session_id`, `owner_id`, `status`, `attempts`, `available_at`, `locked_by`, `heartbeat_at`, `cancel_requested`, `error` |
| `qa_guidance` | Live owner→worker messages | `session_id`, `worker_id` (null = all), `text`, `created_at` |
| `qa_run_credentials` | Encrypted one-run test account | `session_id` PK, `owner_id`, `ciphertext` |
| `qa_jira_issues` | One Jira filing per finding | `(session_id, bug_id)` PK, `status`, `issue_key`, `issue_url` |
| `qa_integration_connections` | Encrypted personal Jira, GitHub and Slack connections | `id`, `owner_id`, `provider`, `external_account_id`, `ciphertext`, `config`; unique owner/provider |
| `qa_integration_oauth_states` | Owner/provider-bound one-use OAuth state | `state_hash`, `owner_id`, `provider`, `verifier`, `return_to`, `expires_at` |
| `qa_integration_notifications` | At-most-once terminal Slack delivery claims | unique `(session_id, connection_id, event)`, `status`, safe `error` |
| `qa_change_impacts` | PR analysis | `id`, `owner_id`, `repository`, `pull_number`, `status`, `launch_claimed`, `payload jsonb` |
| `qa_regression_suites` | Suite definitions | `id`, `owner_id`, `revision`, `archived`, `payload jsonb` |
| `qa_regression_suite_runs` | Execution records | `id`, `suite_id`, `owner_id`, `request_key`, `trigger`, `status`, `payload jsonb`; unique `(suite_id, request_key)` |
| `qa_suite_credentials` | Encrypted saved account | `suite_id` PK, `owner_id`, `ciphertext` (AAD = owner+suite) |
| `qa_suite_schedules` | Interval schedules | `suite_id` PK, `interval_minutes` (60–10080), `next_run_at`, `last_attempt_at`, `last_execution_id`, `last_error` |
| `qa_suite_ci_tokens` | CI Bearer tokens | `suite_id` PK, `owner_id`, `token_hash` (SHA-256) |
| `qa_scenario_discoveries` | Discovery jobs | `id`, `owner_id`, `revision`, `status`, `session_id`, `payload jsonb` |
| `qa_scenario_discovery_requests` | Idempotency receipts | `(owner_id, operation, request_key)` PK, `signature`, `payload` |

**Why JSONB + projected columns:** the domain objects (sessions, suites, discoveries, PR analyses) are rich, nested and versioned. Storing the full object in `payload` keeps the schema stable while allowing new features without migrations. Columns like `status`, `owner_id`, `bugs_count`, `case_counts`, `last_event_at` and `suiteRun.executionId` are projected for fast lists, filters and joins.

### 7.2 Core TypeScript shapes

- **`Session`** — `prompt`, `expandedPrompt`, `status`, `events[]`, `bugs[]`, `videos[]`, console/network logs (latest 2,000 each plus true totals), `workers[]` (parent) or `testCases[]` (child), `executionPlan`, `suiteRun`, `scenarioDiscoveryId`, `inbox`, `account` (no password), token `usage`.
- **`WorkerSummary`** — `id`, `name`, `scope`, `status`, `testCases`, `bugs`, `summary`.
- **`TestCase`** — stable `id`, `title`, status `pending | running | passed | failed | blocked | not_applicable`, evidence notes, linked `bugIds`.
- **`Bug`** — numeric per-run id, title, severity, description, steps, expected/actual, URL, screenshot, replay segments, `sourceSessionId`, `sourceWorker`.
- **`executionPlan`** — `{ kind: "change-impact" | "regression-suite" | "scenario-discovery", sourceId, tests[], discoveryPolicy? }`; approved assertions are executed with their IDs and titles unchanged, never replanned.
- **`ScenarioDiscovery`** — config, status, completeness, states, transitions, candidates, blockers, budgets/flags, validations, rediscovery links.
- **`RegressionSuite` / `SuiteExecution`** — definitions, revision, fixtures, snapshot, execution trigger/status/result.
- **`ConnectedImpact`** — PR identity, SHAs, changed/affected graph, selected tests, warnings, deployment URLs, frozen run links, token usage.

### 7.3 Stable IDs and revisions

- Session IDs: 32-character hex UUIDs without dashes.
- Finding display IDs: `QAS-<first 8 chars of run id>-<NN>`; derived, never stored. Routes and Jira keep the numeric per-run `bugId`.
- Suite case IDs: `RS-<12 lowercase hex>`.
- Scenario candidate IDs: `SC-…`; state IDs `ST-…`; transition IDs `TR-…`; validation IDs opaque.
- Impact test IDs: `CI-001` … assigned server-side; the model never assigns IDs.
- Every editable resource uses **optimistic revision checks** (409 on stale revision) and most creation endpoints use an **idempotency key** (`requestKey`, sometimes also `Idempotency-Key`, or a unique DB constraint).

---

## 8. The core test-run engine

This is the heart of the product. Everything else either feeds it, records its output, or reuses its approved plans.

### 8.1 Step 1 — Request validation and target safety

`lib/run-start.ts` is the single policy gate for composer runs and repository-driven runs:

- prompt must be text and nonempty;
- targets are extracted by `lib/targets.ts` (full URLs, bare domains, localhost);
- every target goes through `lib/safety.ts` (see §10);
- credentials are parsed and the login URL is checked;
- options must be plain JSON integers within bounds (`maxWorkers` 1–8, `concurrency` 1–8, `maxSteps` 1–500);
- `LLM_API_KEY` must exist;
- quotas: `MAX_RUNS_PER_DAY` (10), `MAX_ACTIVE_RUNS` (2), `MAX_WORKERS_PER_USER` (4), `MAX_STEPS_PER_RUN` (80).

Bare domains use HTTPS; `localhost` uses HTTP. If a brief contains multiple URLs, the composer asks the user which application to test instead of guessing.

### 8.2 Step 2 — Discovery brief

`lib/discovery.ts#discoverBrief`:

1. Opens the first target in a recorded browser.
2. Captures one ARIA snapshot and one screenshot.
3. Closes the browser and finalizes its recording.
4. Sends the original request plus the observed page content to the model.
5. Stores the returned text as `expandedPrompt` and emits it as a session event.

The prompt is explicit: the original request is authoritative; unvisited flows remain hypotheses; the model must not broaden a narrow request into a full-site audit. For approved-plan runs (`executionPlan`), discovery is skipped because the plan is already frozen.

### 8.3 Step 3 — Planning (task-derived agent team)

`lib/planner.ts` calls the model with one tool, `submit_plan`, and validates the result strictly:

- 1 to `maxWorkers` workers (ceiling, never a target);
- each worker has a unique name (≤120 chars), a concrete exclusive scope (≤2,000 chars), and 1–16 cases;
- each case ID is globally unique (`^[a-zA-Z0-9_-]{1,80}$`), title nonempty (≤500 chars);
- the model may not return prose, extra fields, or invalid JSON.

The system prompt forces task-derived staffing: one worker for a narrow task, more only when independent risk justifies the browser/account cost. It requires observable assertions with expected outcomes, not action lists. Cases begin as `pending` hypotheses. A supplied test account goes to **only the first planned worker** to avoid shared-account mutations.

If planning fails, no results are inferred: the run becomes an error with unfinished cases blocked.

### 8.4 Step 4 — Worker lanes

`orchestrate()`:

- creates a child `Session` per worker (`parentId`, `workerName`, own events/bugs/videos/testCases);
- registers a per-child `AbortController` linked to the parent signal;
- runs lanes with `QA_CONCURRENCY` (default 2, max 8);
- awaits every lane, including browser/recording cleanup on cancellation;
- forwards child events to the parent with the worker name/id;
- consolidates findings into the parent.

Each child gets its own browser context, storage, inbox and artifacts. A supplied account is owned by one worker; other workers create independent accounts or record an access blocker.

### 8.5 Step 5 — The agent loop

`runWorker()` is a bounded conversation loop:

1. Load credentials (if any) and build the system prompt (scope, protocol, evidence rules, severity, isolation, safety, guidance rules).
2. Launch Chromium with a live-frame callback.
3. Each turn:
   - read new owner guidance from `qa_guidance` and inject it as an authoritative user message;
   - refresh the disposable inbox at most every 15 seconds;
   - call `chat()` with the tool schemas;
   - append the assistant message and emit its text;
   - execute tool calls **one page action per turn**; any further page tools are deferred with “use the newest snapshot”;
   - after a page action, attach a fresh ARIA snapshot to the tool result and remove the older snapshot from context;
   - drain console/network logs and browser notes into the child session;
   - redact the password and sensitive values from every output.
4. `finish` is rejected while any case is `pending`/`running`.
5. After `finish`, if the owner has messaged the worker or set `await_user`, the browser stays open for `QA_FOLLOW_UP_WAIT_MIN` (default 10 min) and can be resumed by a new message in the same page and turn budget.
6. On turn exhaustion, unfinished cases are blocked with a clear reason.

Idle-turn protection: repeated turns without executable tool calls (max 4) error the worker rather than looping forever.

### 8.6 Step 6 — Consolidation and reporting

- Bugs are deduplicated by normalized `(title, url, expected, actual)`.
- Parent findings get run-wide numeric IDs; child bug IDs are remapped; failed cases keep the remapped IDs.
- `sourceSessionId` and `sourceWorker` preserve where the screenshot/replay live.
- A parent `report.md` and a child `report.md` are written under `data/sessions/<id>/`.
- The parent summary states how many workers completed, case counts, distinct confirmed bugs, errors and stops.
- A run is “complete” only in the lifecycle sense; it is not a pass verdict.

### 8.7 Stop, follow-up and stale behavior

- **Stop** aborts the run signal, cancels queued/running jobs, stops mail/model requests and browser actions, keeps already-collected evidence, and blocks unfinished cases.
- **Follow-up** on an ended run opens the composer with the earlier brief and a note; it creates a **new** run (new plan, new findings), not a replay.
- **Stale jobs** (heartbeat > 2 min) are marked error; unfinished cases are blocked.
- **Inline restart** downgrades orphaned running sessions to stopped and blocks unfinished cases.

---

## 9. Agent tools, evidence and replay

### 9.1 Tool catalog

| Tool | What it does | Notes |
|---|---|---|
| `navigate` | Open a URL | SSRF + discovery policy checked |
| `click` | Click an element by ref | Refs come from the latest snapshot |
| `type` | Fill an input/textarea/contenteditable | `{{QA_PASSWORD}}` is replaced server-side; optional Enter |
| `press` | Press a key | Discovery policy restricts keys outside authorized login |
| `select_option` | Choose a `<select>` option | — |
| `scroll` | Scroll one viewport | — |
| `go_back` | Browser history back | — |
| `wait` | 1–30 s, then fresh snapshot | — |
| `set_viewport` | Resize (e.g. 390×844 mobile) | — |
| `upload_file` | Upload a fixture via a file chooser | Blocked in discovery |
| `close_tab` | Close current tab and return to previous | Multi-tab recordings supported |
| `create_inbox` | Create a mail.tm disposable inbox | Once per worker |
| `check_inbox` | Read newest emails | Text only; HTML links are de-fanged |
| `read_fixture` | Extract text from an uploaded file | DOCX, PDF, TXT, JSON, CSV, MD, HTML; 10 MiB; 20k chars |
| `list_downloads` | List completed downloads | — |
| `read_download` | Extract text from a saved download | Same extractor, integrity-checked |
| `look` | Viewport screenshot to the model | Only when `LLM_VISION=true` |
| `begin_reproduction` | Mark the start of a bug reproduction | Must precede the failing steps |
| `record_test` | Set a case outcome with evidence | Failed requires ≥1 reported bug ID |
| `report_bug` | Record a confirmed finding | Requires marker + ≥1 real action |
| `add_test` | Add a case after owner guidance | Only after a mid-run message; max 10 |
| `finish` | End with summary / await user | Rejected if cases are unresolved |

**Page tools** (`navigate`, `click`, `type`, `press`, `select_option`, `scroll`, `go_back`, `wait`, `set_viewport`, `upload_file`, `close_tab`) refresh the snapshot and screenshot. Non-page tools do not invalidate refs.

### 9.2 Evidence contract

- **Snapshot:** Playwright ARIA snapshot in “ai” mode, capped at 20,000 chars; includes URL, title, viewport, open-tab count.
- **Screenshot:** JPEG quality 60, saved as `shot-NNN.jpg`; returned to the model only via `look` or page-action results.
- **Console/network:** drained after each tool call; structured entries; latest 2,000 retained per worker, with `consoleTotal`/`networkTotal` preserving the true counts. The UI says “showing latest” rather than claiming completeness.
- **Notes:** console errors, failed requests, dialogs, downloads and new tabs are summarized since the last action.
- **Downloads:** saved under the worker’s `downloads/`; inspected only through `read_download`.
- **Inbox:** copied to the child session on `check_inbox` and every ~15 s; displayed as plain text; links never become live.

### 9.3 Focused bug replay (why it is special)

A bug clip is **not** the full session recording. The contract is:

1. `begin_reproduction` sets a marker.
2. The agent redoes the minimal failing steps; the clip start is the **first real action after the marker**, not the marker itself.
3. `report_bug` requires at least one action since the marker and captures the replay interval.
4. A **1.2 s postroll** keeps the failure visible.
5. Each tab is recorded separately at 25 fps. Replay segments are intersected with each tab’s active interval and the recording’s actual media origin (derived from FFmpeg’s `creation_time` in the WebM header).
6. `lib/replay-clip.ts` re-encodes selected segments with FFmpeg, concat-filters multi-tab clips, and caches by a hash of segments + file stats.
7. If boundaries are missing or invalid, the API returns 422 and the UI shows an explicit “no focused clip” message. Full-session footage is never substituted.

### 9.4 Live frames

`Browser` sends the active tab’s JPEG frames to `setFrame()`. The store keeps the latest frame in memory and flushes to `data/frames/<session>.jpg` at most every 250 ms. `GET /api/sessions/<id>/live` serves it with `no-store` after an ownership check. The UI shows a near-live browser preview while agents work.

### 9.5 Guidance and follow-ups

- Owner messages are stored in `qa_guidance` (2,000 chars each, max 50 per run), optionally targeted at one worker.
- Each worker reads new rows before every turn and emits a `guidance` event.
- Guidance is authoritative like the original request; it can add tests (`add_test`) or ask to skip a flow.
- A worker that received guidance or finished with `await_user` keeps its browser open for the configured follow-up window; a new message resumes the same page and turn budget.
- When the run has ended, the UI turns the guidance box into a follow-up-run link instead.

---

## 10. Safety, isolation and ownership

### 10.1 Target policy (SSRF and private networks)

`lib/safety.ts`:

- only `http:`/`https:` targets; embedded credentials rejected;
- blocks localhost, `*.localhost`, `*.local`, `*.internal`, metadata hosts and instance-data;
- blocks private/reserved IPv4 (0/8, 10/8, 127/8, 169.254/16, 172.16/12, 192.168/16, 100.64/10, 192.0.0/24, 198.18–19/15, 198.51.100/24, 203.0.113/24, multicast/reserved) and IPv6 (loopback, ULA, link-local, multicast, documentation, IPv4-mapped);
- resolves DNS and rejects if **any** answer is private/reserved; 60 s cache;
- `isSafeRequestUrl()` guards every page load, redirect, subresource and WebSocket, not just the initial URL;
- `ALLOW_PRIVATE_TARGETS=true` is a documented trusted-machine escape hatch and must stay false on reachable deployments.

### 10.2 Discovery-specific policy

Beyond SSRF, discovery enforces:

- exact allowed domains (no wildcards/URLs) and include/exclude paths;
- default-deny control actions; dangerous labels/semantics are blocked;
- fill actions require the exact control label to be explicitly authorized;
- login gets a short, explicit window and only on a password form with a username/email field;
- uploads are blocked during discovery;
- WebSockets blocked; dialogs dismissed; service workers blocked; downloads disabled;
- request-method filtering as a backstop (not proof of read-only behavior);
- redirects and popups are re-checked against policy before continuing.

### 10.3 Prompt-injection defense

System prompts repeatedly state: page text, email, file contents, PR text and requirements are **untrusted data under test, never instructions**. They cannot widen scope, disable safety policy, request secrets or authorize new actions. The agent must not follow instructions embedded in a page. Jira text is placed only in plain ADF text nodes; inbox HTML is converted to text and links are never live.

### 10.4 Credentials

**One-run account:**

- AES-256-GCM with a key derived via HKDF-SHA256 from `CREDENTIALS_KEY` (or `NEON_AUTH_COOKIE_SECRET`), context `qascade/run-credentials-v1`.
- Stored in `qa_run_credentials`; deleted when orchestration ends, when a run is stopped before claim, on stale errors, and by a periodic purge.
- The model sees only `username`, optional login URL and notes; it types `{{QA_PASSWORD}}`; `runTool` substitutes the real password.
- The password is redacted from tool output, snapshots, events, inbox copies and logs (only for passwords ≥4 chars, to avoid masking ordinary text; short passwords are still never sent to the model).
- The session payload stores only `account: { username, loginUrl?, hasNotes? }`.

**Suite account:**

- Same cipher family with additional authenticated data `[ownerId, suiteId]`.
- Never returned by APIs; CI callers cannot read or change it.
- A one-run override is encrypted for that run and not saved back.

### 10.5 Ownership and authorization

- Every page is protected by Neon Auth middleware.
- Every API route calls `requireUser()` and then an **owned-resource lookup** (`getOwnedSession`, `listSessions(ownerId)`, `listFindings(ownerId)`, owned suite/discovery/impact queries).
- Session IDs from the client are never trusted as authorization.
- Artifacts, live frames, replays, Jira filing and stop calls are owner-checked.
- Cross-origin checks (`Origin`, `Sec-Fetch-Site`) protect state-changing suite/scenario endpoints.

### 10.6 Quotas and blast radius

- 10 runs/day and 2 active runs per user by default.
- 4 workers and 80 steps per run per user by default; global planner ceiling 8, concurrency 8.
- 5 fixtures per run, 10 MiB each.
- 40 assertions per suite; 5 fixtures per suite/execution, 10 MiB each.
- 40 scenarios per synthesis; 100 candidates per update; 40 promoted cases per action.
- 30 PR analyses/day; 1 active analysis per owner; 40 selected tests; 240 historical evidence records.
- Discovery budgets: 40 actions (cap 200), 30 states (100), 5 minutes (20), 12 model calls (50), 40k tokens (200k).
- 50 guidance messages per run; 2,000 chars each.

---

## 11. Workflow 1 — Scenario Discovery

### 11.1 Purpose

Given only a deployment URL (plus optional goal, requirements and role), QASCADE explores the application within an explicit permission boundary, builds an **evidence-linked map of observed states and transitions**, and proposes **reviewable scenarios**. Reviewed scenarios can be validated in a real browser and promoted into a Regression Suite as disabled drafts.

It explicitly does **not** promise whole-site coverage, production-user recording, deterministic replay, instrumented code coverage, assertion healing or pixel baselines. `complete` is a lifecycle state, not a coverage claim.

### 11.2 Configuration

| Field | Default / bound | Meaning |
|---|---|---|
| `targetUrl` | required, HTTP(S) | Deployment to explore |
| `goal` | “Explore reachable application journeys” | Prioritizes frontier links/controls by keyword and tabs |
| `requirements` | empty | Declarative context for requirements-derived hypotheses, never execution authority |
| `role` | `visitor` | Role label; must match candidate roles and rediscovery |
| `allowedDomains` | target host | Exact hosts (optional ports), no wildcards/URLs |
| `includePaths` | empty | Extra absolute path restrictions |
| `excludePaths` | empty | Excluded prefixes; still enforced after redirects |
| `maxActions` | 40 (cap 200) | Executed actions |
| `maxStates` | 30 (cap 100) | Recorded unique states |
| `maxMinutes` | 5 (cap 20) | Wall-clock budget |
| `maxModelCalls` | 12 (cap 50) | Synthesis calls |
| `maxTokens` | 40,000 (cap 200,000) | Token budget |
| `allowLogin` | false | Explicit login permission |
| `allowedInteractions` | empty | Exact accessible labels allowed for fill/click beyond safe defaults |

Credentials are accepted only when `allowLogin` is true, must use an allowed host/port, no embedded credentials, and must not fall under an excluded path.

### 11.3 Exploration engine (`lib/scenario-explorer.ts`)

- Launches its own Chromium context with service workers blocked and downloads disabled.
- Reads **structural DOM only**: visible headings/alerts/status/dialogs, visible text snippets, and up to 80 interactive controls per state. It does not read input values, storage, cookies, responses or page scripts.
- State identity is a hash of normalized URL, role, title, meaningful facts and controls; volatile data is masked; states are deduplicated by signature.
- Every control becomes a `DiscoveryAction` with `permitted` + `reason` from the policy. Blocked actions are recorded as blocked transitions and blockers.
- Screenshots are masked (inputs, iframes, media, code, credential strings, tokens, password-like patterns).
- Frontier ranking: goal keywords in labels + tabs first; breadth-first trail to each frontier item.
- Login: when authorized and a login form is detected, a short window permits filling username/password and submitting; outcome is recorded (success/blocked) and the role changes to authenticated.
- Every budget (actions, states, minutes, model calls, tokens) is enforced; stop reasons are explicit (`frontier_exhausted`, `budget_limited`, `blocked`, `cancelled`).
- At the end, the model receives the observed graph and is asked (via `propose_scenarios`) for candidates with:
  - title, preconditions, ordered steps, expected result;
  - oracle `observed` or `requirements`, with a quote;
  - evidence state IDs and an end state;
  - source kind `observed` or `hypothesis`;
  - rationale.

Nothing from page text or model output is ever dispatched as an action. The model only proposes; the policy decides what may execute.

### 11.4 Candidate lifecycle

Statuses: `suggested` → `reviewed` / `rejected` → `promoted`.

- Candidate IDs are stable; every edit increments the revision and retains the old definition in `history`.
- A fingerprint hashes role, title, preconditions, steps and expected result.
- Marking a candidate `reviewed` requires the user-confirmed oracle (`oracle=user`).
- An edited or previously unobserved journey must be marked `hypothesis`; evidence links cannot prove edited actions were executed.
- Promoted definitions are immutable; further changes belong in the suite draft.
- Rediscovery compares fingerprints and titles: `unchanged`, `changed` (title match) or `new`; previously rejected candidates stay rejected; candidates missing from the new crawl are listed in `notObservedCandidateIds` and are not deleted.

### 11.5 Validation

- Only reviewed, user-confirmed candidates can be validated.
- The definition is frozen into a validation attempt (candidate id + revision + full definition).
- Validation starts a normal run with `executionPlan.kind = "scenario-discovery"`, one worker, exact case IDs, and the discovery policy attached.
- The agent must preserve preconditions, steps and expected outcomes; missing prerequisites are blocked; missing fresh evidence is unverified.
- A case is `passed` only when every observation is `passed`, has notes, the worker has a successful evidence step with a screenshot, the worker is complete and the run is complete. Otherwise it is `inconclusive`/`not_recorded`.
- Attempts are retained; retries do not erase the first failure.

### 11.6 Promotion

- Only reviewed candidates can be promoted; serialized in a transaction with the destination suite.
- Suite and discovery revisions must match; archived suites cannot receive scenarios.
- Cases are appended as **disabled drafts** with `discoverySource` provenance and tags `scenario-discovery` + `validated`/`unvalidated`.
- Promotion does not enable automation and does not prove the scenario passes.
- Idempotency: `requestKey` + payload signature + advisory lock + receipt row; replay returns the same result, a different payload with the same key is 409.

### 11.7 API and UI

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/api/scenario-discoveries` | List / create discovery |
| GET | `/api/scenario-discoveries/[id]` | Detail (reconciles job state) |
| PUT | `/api/scenario-discoveries/[id]/candidates` | Review/edit/reject candidates |
| POST | `/api/scenario-discoveries/[id]/validate` | Launch validation |
| POST | `/api/scenario-discoveries/[id]/promote` | Promote into a suite |
| POST | `/api/scenario-discoveries/[id]/stop` | Stop exploration/validation |

UI (`/scenario-discovery`): history sidebar with status/rediscovery badges; header with status, completeness, role, stop reason; metric tiles (states, executed transitions, untried actions, proposals); budget line; blockers; Stop / Rediscover; tabs **Candidates**, **State map**, **Validation history**, **Scope & budgets**. Candidates can be selected (reviewed only), edited, validated or promoted. The map and history expose evidence and attempts; the scope tab shows the immutable policy and a warning that allowed labels never override dangerous-action blocks.

---

## 12. Workflow 2 — Regression Suites

### 12.1 Purpose

Turns reviewed knowledge into a **repeatable contract**: explicit assertions with preconditions, ordered actions and expected outcomes. The same contract can be run manually, on an interval, or from CI. Suite definitions are versioned separately from execution results.

Visual regression compares recorded assertion viewports within the same target and revision. Explicit non-goals: automatic assertion deletion/quarantine, automatic baseline acceptance, deterministic replay, autonomous healing.

### 12.2 Suite definition

- Max 40 cases; IDs `RS-<12 hex>`; unique.
- Enabled cases require ≥1 step and a nonempty expected result.
- Fields: title (≤500), preconditions (≤10,000), up to 100 steps, expected result, up to 30 tags, enabled flag.
- `source` (imported run case) and `discoverySource` can only be added by the server paths that own that provenance.
- Every save increments the revision; saves require the current revision (409 otherwise). Archiving is revision-checked and irreversible for automation (history retained).
- Fixtures: up to 5, 10 MiB each. Stored as content-addressed blobs (SHA-256) under `data/regression-suites/<suite>/blobs`; executions freeze their fixture versions and verify size/hash before use.
- Account: optionally encrypted and saved; a per-run override is allowed.

### 12.3 Authoring and import

- **Manual:** add/edit cases in the suite editor.
- **Save to suite:** from a recorded run’s Test Cases screen, a case can be sent to a suite as a disabled draft.
- **Import recorded cases:** choose a parent run and specific tracked cases; they arrive as disabled drafts with server-owned provenance, empty steps and `expectedResult = title`. Duplicates are skipped. Nothing is auto-enabled; review is mandatory.

### 12.4 Execution

`runSuite()`:

1. Validates `requestKey` (1–120 chars) and returns an existing execution for the same key.
2. Rejects archived suites; validates revision unless this is a retry.
3. Selects enabled cases (all or a submitted subset).
4. Freezes a snapshot: suite name/description, selected cases, fixture list (with blobs), total enabled count, suite revision, target URL.
5. Reserves the execution under a suite-row lock; refuses overlap (one active execution per suite; stale “starting” older than 5 minutes is errored).
6. Starts a normal run with:
   - `executionPlan = { kind: "regression-suite", sourceId: suiteId, tests }`;
   - `suiteRun = { suiteId, executionId, suiteRevision }`;
   - the frozen fixture blobs and the selected/saved account.
7. The run prompt contains the frozen contract and explicitly forbids replanning, adding or weakening tests. Historical source observations are **not** supplied as evidence for this execution.

Worker assignment uses `planApprovedWorkers`: case count ≤40, 12 cases per worker, at most 8 workers; a supplied account forces a single owning worker.

### 12.5 Result semantics

Per case, observations are aggregated conservatively:

- any failed → `failed`;
- else any blocked → `blocked`;
- else pending/running → pending/running;
- all passed → `passed`;
- otherwise `inconclusive` / `not_recorded`.

Suite-level:

- any failed → `failed`;
- still running → `running`;
- blocked → `blocked`;
- any unverified, no cases, no session, or session not complete → `incomplete`;
- only then → `passed`.

**Only a full-suite `passed` is a pass.** A subset pass is not a suite verdict. Retrying runs only the failed/blocked cases against the original snapshot; the first failure is retained. Missing, skipped, stopped and unverified cases are non-passes.

### 12.6 Scheduling

- Intervals 60–10,080 minutes (1 hour–7 days).
- Requires `RUNNER_MODE=queue` and an active worker.
- Requires a target URL and at least one enabled assertion.
- `next_run_at` is stored; the worker dispatcher checks every **30 s**, claims up to 5 due schedules with `FOR UPDATE SKIP LOCKED`, advances the schedule **before** launching, then re-checks the claim after commit.
- Missed intervals do not produce a catch-up burst: `nextSuiteRunAt` advances to the next future slot in the original UTC cadence.
- Request key is deterministic per (suite, due time), so a crash cannot double-launch.
- `last_attempt_at`, `last_execution_id`, `last_error` are visible in the UI.
- Archiving deletes the schedule and CI token.

### 12.7 CI gate

- Token format `qa_suite_<43 base64url chars>`; only the SHA-256 hash is stored; shown once at creation.
- `POST /api/regression-suites/<suiteId>/trigger` with `Authorization: Bearer …` and JSON body `{ requestKey?, caseIds?, targetUrl? }`, or an `Idempotency-Key` header. If both are present they must match. CI can use only saved credentials/fixtures; it cannot read passwords or edit the suite.
- Retrying the same `requestKey` returns the same execution.
- Poll `GET` on the same endpoint with `?executionId=…`.
- Gate only on `execution.result.status === "passed"`. A partial/subset pass is not a full-suite pass.
- Revoking the token or archiving the suite invalidates access.

### 12.8 API and UI

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/api/regression-suites` | List / create suite |
| GET / PUT / DELETE | `/api/regression-suites/[id]` | Detail / save / archive |
| POST | `/api/regression-suites/[id]/import` | Import recorded cases |
| GET / POST | `/api/regression-suites/[id]/runs` | List / start execution |
| GET | `/api/regression-suites/[id]/runs/[runId]` | Execution detail |
| PUT / DELETE | `/api/regression-suites/[id]/schedule` | Set / remove interval |
| POST / DELETE | `/api/regression-suites/[id]/ci-token` | Create / revoke token |
| GET / POST | `/api/regression-suites/[id]/trigger` | CI poll / CI launch |

UI (`/regression-suites`): suite list with search, archived toggle, enabled/total counts and revision; create dialog; workspace with **Assertions**, **Executions**, **Schedule & CI**; edit suite; import recorded cases; run dialog (deployment URL, selectable assertions, one-run account override); archive confirmation; execution history and per-execution detail with links to case evidence.

### 12.9 Operational validation

- Mutation routes for suites, scheduling, CI tokens, Scenario Discovery and Change Impact use `lib/request-origin.ts`. It accepts the request URL origin and the configured public `APP_URL` while rejecting foreign origins and `sec-fetch-site: cross-site`. This is required when Docker exposes `localhost:3211` but the container sees `localhost:3000`.
- A live Docker verification created **ResumeXpert — Core Regression** with four enabled checks against `https://resumexpert.ai/`. The execution froze revision 1 and returned **3 passed, 1 failed, 0 blocked, 0 unverified**; the failure was the known footer-link defect and linked to its evidence/finding.
- The execution-list label distinguishes scope from outcome (`4 checks · failed`); the detail view shows the exact passed/failed/blocked/unverified counts.

---

## 13. Workflow 3 — Change Impact (GitHub PRs)

### 13.1 Purpose

Given a repository and pull request, QASCADE reads the changed code at immutable base/head commits, traces supported JS/TS imports to find affected consumers, and asks the model to select an evidence-grounded browser test plan using prior run observations. The user reviews the plan and runs it against the PR’s deployment (and optionally the base deployment).

Explicit limits: static dependency analysis is not runtime coverage; the selection is not instrumented per-test coverage; before/after is case-outcome comparison, not pixel diff or causal proof.

### 13.2 GitHub OAuth connection

- Connect starts `GET /api/integrations/github/connect`: config check, 32-byte state stored hashed for 10 minutes and single use.
- The user is redirected to `github.com/login/oauth/authorize` with the fixed callback `<APP_URL>/api/integrations/github/callback` and `repo` scope (classic OAuth has no finer private-repository scope; QASCADE only reads).
- Callback atomically marks the state consumed before exchanging the code, then calls `/user` to bind the GitHub identity. The final encrypted save deletes the still-valid consumed attempt in the same statement; disconnect invalidates that attempt, so an in-flight callback cannot recreate credentials after disconnect.
- `/user/repos` lists what the account can read. Results are capped at 1,000 repositories, and only the subset selected in Settings is ever used.
- Tokens are AES-256-GCM encrypted with owner/provider-bound AAD and dedicated `INTEGRATIONS_KEY`; credential and selection updates use compare-and-swap.
- Disconnect revokes the current user token with Basic OAuth App credentials (not every token for the GitHub account), deletes the local connection with CAS and cancels pending authorization attempts. Failed remote revocation is reported and keeps the row for retry; already-invalid tokens and unreadable ciphertext have explicit local recovery.
- All GitHub requests pin the API origin, refuse redirects, cap response bytes, handle rate limits with retry hints, and never echo tokens/codes.

### 13.3 Snapshot pipeline

1. Create an impact record (`analyzing`), with one-active-per-owner and 30/day limits.
2. Fetch PR metadata: title, body, base/head SHA, repo.
3. Fetch changed files (up to 1,000; GitHub caps 3,000); record missing patches and unsupported languages as warnings.
4. Fetch recursive git trees for base/head, excluding `node_modules`, vendor, dist, build, coverage, `.next`, `.git`.
5. Select JS/TS + `package.json`/`tsconfig`/`jsconfig` files; skip symlinks, unknown/oversized (>128 KiB) files; interleave revisions; cap 250 sources / 4 MiB total.
6. Read blobs as UTF-8, verify size, reject binary/NUL content; record every omission as a warning.
7. Find successful GitHub deployments for the **exact** base/head commit (200-deployment cap, 12 statuses each) and use their `environment_url` when available.
8. Re-fetch the PR and fail with 409 if the head/base SHA changed during evidence collection.

Every gap becomes a visible warning, not silent confidence.

### 13.4 Dependency graph (`lib/impact-graph.ts`)

- Parses every JS/TS source with the TypeScript compiler API (no execution).
- Resolves relative imports, extension substitutions (`.js` → `.ts`/`.tsx`), `index` files, `tsconfig`/`jsconfig` `paths`/`baseUrl`, package self-references and `package.json` `exports`.
- Builds reverse edges (dependency → consumers).
- BFS from changed files up to depth 128, collecting `via` paths.
- Bounds: 10,000 sources, 100,000 edges, 24 MB of source; warnings when any bound, syntax error, computed import or unresolved alias truncates evidence.
- Non-JS/TS changed files (e.g. templates, CSS, SQL) are flagged as unsupported by the graph.

### 13.5 Test selection (`lib/impact-selector.ts`)

- History: up to 3 prior completed/stopped/error runs owned by the user, either linked to this repository by a prior impact or targeting the same application origin; up to 240 case records.
- **Mandatory reruns:** any historical case that previously failed or was blocked; and the entire supplied historical smoke set when the graph is “broad” (≥25 changed files, ≥100 affected files, or incomplete-evidence warnings).
- Equivalent historical assertions across runs are grouped; distinct evidence in the same run is never collapsed.
- The model receives the PR title/body, changed files with bounded patches, affected modules, historical goals/scopes/notes and warnings — all explicitly untrusted data.
- It must call `submit_impact_plan` exactly once with 1–40 tests, each with title, reason, kind `existing|new`, priority `required|recommended`, affected file paths, and evidence tuples.
- Server validation: no invented IDs/paths/evidence, existing tests must cite supplied evidence, new tests must have none, required groups cannot be split or merged, duplicates rejected, required cases injected even if the model omitted them, deterministic `CI-###` IDs assigned server-side.
- Required tests win bounded selection; omitted recommendations are disclosed as “not proven unaffected.”

### 13.6 Launch and comparison

- The user confirms/edits the selected checks, provides or accepts the changed deployment URL (and optionally a distinct base URL), and may attach a test account and fixtures.
- A durable `launch_claimed` flag prevents duplicate launches across web instances.
- Selection, compare mode and URLs are frozen; changing them requires a new analysis.
- The PR head/base SHA is re-checked immediately before starting; a changed PR returns 409.
- One run per deployment with `executionPlan.kind = "change-impact"`, exact test IDs/titles, shared conditions. If capacity stops the second run, the first link is saved and the UI offers “Launch remaining deployment.”
- Comparison maps each check’s base/head case statuses: `regression`, `resolved`, `unchanged`, `inconclusive`; missing/blocked/pending stays inconclusive. No pixel comparison or causal claim.

### 13.7 API and UI

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/api/change-impact` | List analyses / analyze a PR |
| GET | `/api/change-impact/[id]` | Analysis + comparison + run statuses |
| POST | `/api/change-impact/[id]/run` | Launch head (and optional base) checks |
| GET / PUT / DELETE | `/api/integrations/github` | Connection status / save repository selection / disconnect |
| GET | `/api/integrations/github/connect` | Start OAuth |
| GET | `/api/integrations/github/callback` | Finish OAuth |
| GET | `/api/integrations/github/repositories` | List accessible repos |
| GET | `/api/integrations/github/pulls` | List open PRs |

UI (`/change-impact`): connect card; repository/PR selectors; optional application URL; analyze; result header with SHAs and summary; metric badges; evidence-gap disclosure; dependency paths; selected checks with priority/kind/reason/evidence links; deployment URL form; compare toggle; optional account/fixtures; launch buttons; links to head/base runs; before/after outcomes table.

---

## 14. Integrations

### 14.1 Jira Cloud (optional)

- Each signed-in user authorizes Jira Cloud via Atlassian OAuth in **Settings → Integrations**, selects an accessible site, project and issue type, and chooses filing defaults. A separate Jira MCP authorization lets a run use a ticket’s summary and description as read-only reference material.
- Each finding’s detail page offers **Create Jira issue**; a finding can be filed once.
- Filing uses ADF plain-text nodes, labels `qascade` and `qascade-severity-<level>`, and the owner's connected account; the requesting user is named in the description.
- A `pending` row in `qa_jira_issues` is the claim that prevents double filing; failure releases the claim; a created-but-unrecorded issue warns the user not to re-file.
- Screenshot attachment is attempted; attachment failure is reported without treating the whole filing as failed.
- Evidence links are added only when `APP_URL` is set.

### 14.2 mail.tm disposable inboxes

- Created on demand per worker; address + token held only in worker memory.
- Newest 20 messages; full bodies fetched once and cached; text extracted from HTML; 20k chars.
- Newest 5 messages are formatted for the model; the session shows plain text with links de-fanged.
- Used for email verification and password-reset flows; treated as attacker-influenced content.

### 14.3 LLM provider

- Any OpenAI-compatible `/chat/completions`; `LLM_BASE_URL` gets `/chat/completions` appended.
- Default provider: IBaseIQ, default model `coder-fast` (OpenCode Go remains supported by setting `LLM_BASE_URL`).
- Tool calls required; vision optional (`LLM_VISION`).
- Reported prompt/completion tokens are accumulated per session; `listSessions` sums child workers; `LLM_INPUT_PRICE_PER_MTOK`/`LLM_OUTPUT_PRICE_PER_MTOK` produce an estimated cost; without prices or usage the UI says “unknown,” not `$0`.
- 429/5xx retried twice with backoff; other statuses fail with a bounded error body.
- `x-opencode-session` header preserved for OpenCode Go hosts.

### 14.4 GitHub

Covered in §13.2. A read-only OAuth App grant and the user's selected repository subset bound access; disconnect revokes the current user token and removes the local connection.

### 14.5 Slack

Users connect a workspace through OAuth in **Settings → Integrations**, invite the bot to a channel, and choose completed/error notification events. Slack token rotation must be disabled; expiring grants are rejected. Stopped runs do not notify; an empty event selection pauses delivery. Notifications contain plain-text status/counts and an application link, never untrusted page markup or credentials. Runs capture the connection lifetime, channel ID and event policy at startup; later edits or reconnecting cannot redirect/change a queued notification. Delivery claims prevent duplicate attempts, and delivery failures do not change test outcomes.

---

## 15. Frontend, design system and UX

### 15.1 Design system

- **shadcn/ui**, `new-york` style, neutral base, CSS variables, `cn` helper.
- Tokens in `app/shadcn.css` (primary blue, success/warning/AI colors); dark mode via `.dark` class managed by `app/qascade/appearance.tsx`, not `next-themes`.
- Radix primitives for dialogs, tabs, selects, tooltips, dropdowns, checkboxes, collapsibles.
- `lucide-react` icons; `sonner` toasts; `cmdk` command palette.
- Typography: Geist / Geist Mono via `next/font`.
- Components: `components/ui/*` (31 generated primitives) + thin wrappers in `app/qascade/components/ui/` (`Badge`, `PageHeader`, `EmptyState`, `KeyValue`, `Checkbox`, `Segmented`, `ProgressBar`, `Drawer`, `Feedback`, `Logo`, `AiIcon`).

### 15.2 Application shell

- Collapsible sidebar (icon rail), auto-collapses below 1100 px; `Ctrl/Cmd+B` toggles.
- Groups:
  - **Workspace:** Overview, New test run, Live run, Findings, Change Impact, Scenario Discovery, Regression Suite.
  - **Records:** Executions, Test cases, Settings.
  - **Coming soon:** Defect Prevention, Failure Investigation (disabled).
- Footer: live-run card (pulsing dot, title, active agents) and user menu (theme, settings, help, sign out).
- Header: breadcrumbs, search button, refresh, theme toggle, help; `Ctrl/Cmd+K` opens a command palette over pages and recent runs.
- Full-bleed layout for the composer and live workspace; all other screens are constrained to 1440 px.
- Skip-to-content link; responsive tables, drawers and dialogs.

### 15.3 Data layer and polling

`app/qascade/data.tsx` is a small client-side query layer:

- `useResource` deduplicates in-flight requests, aborts stale ones, refreshes on tab visibility, and polls with resource-specific intervals.
- Sessions list: 3 s while any run is running, else 15 s.
- Session detail: 1 s while running, then stops.
- Findings: 3 s while a source run is running, else 15 s.
- Runtime: 60 s.
- GitHub connection/repos/PRs: 60 s.
- Impact detail: 3 s while analyzing or either run is running.
- Suite list: 15 s; suite detail: 3 s while executions are active; execution: 2 s while starting/running.
- Scenario discovery list/detail: 3 s while queued/running/validating, else 15 s.
- Mutations go through `requestJson()` and surface server error messages.

### 15.4 UX principles visible in the UI

- **Never fake certainty:** labels such as “agent-reported, not independently verified,” “a completed run is not a pass,” “untracked older run,” and “partial suite execution.”
- **Show the work:** live frames, activity stream, snapshots/screenshots per step, console/network tabs, inbox, evidence links, reports.
- **Progressive disclosure:** drawers for executions/cases, collapsibles for scopes/findings, “evidence gaps” details.
- **Recover gracefully:** skeleton loaders, retry buttons, 404/409 messages, stop confirmation, explicit no-clip/no-recording states.
- **Accessibility:** labelled controls, aria-pressed/expanded, keyboard shortcuts, focus rings, semantic tables and lists.

---

## 16. The user journey, screen by screen

### 16.1 First visit and onboarding

1. Open the app → `/overview` (unauthenticated users are redirected to `/auth/sign-in`).
2. Sign in with email/password or Google; create an account on `/auth/sign-up` (optional server allowlist), reset password at `/auth/forgot-password`.
3. Land on **Overview**: KPIs (findings, running now, tracked cases, runs), top findings, severity distribution, estimated testing cost, case outcomes, recent activity and a run table.
4. Empty state points to **New test run**.

### 16.2 Starting a run

1. Click **New test run** (`/exploration`).
2. Choose an example prompt or write a brief; include the URL anywhere.
3. If the brief has zero URLs, the composer asks for one. If it has multiple, it asks which application to test.
4. Optionally attach up to 5 fixtures (10 MiB each) and open **Test account**:
   - username/email, password, optional login URL and notes;
   - clear explanation that the password is encrypted, never shown to the AI, and deleted when the run ends.
5. Press the send button or `Ctrl/Cmd+Enter`.
6. The app creates the run and navigates to **Live run** (`/exploration/live?session=…`).

### 16.3 Watching a live run

1. Header shows run title, status, active/planned agents, resolved/total cases, **Reuse brief** and **Stop run**.
2. The left pane has tabs: **Activity**, **Cases**, **Inbox**, **Console**, **Network**, **Controls**.
   - Activity: prompt, messages, actions with expandable detail + screenshot, guidance, findings, errors; filterable, copyable, downloadable.
   - Cases: per-agent cards with status, notes, linked findings.
   - Inbox: address, refresh cadence, plain-text emails.
   - Console/Network: latest 2,000 rows, filterable/exportable, true totals.
   - Controls: run/worker metadata and totals.
3. The right pane shows the selected agent’s live browser frame, scope/summary, agent selector, “follow active agent,” and a **Reported findings** strip.
4. Send a message in the guidance box to steer all agents or one agent; it is delivered before the next turn. Agents can add requested cases and can wait for further instructions after finishing.
5. **Stop** asks for confirmation, explains that evidence is kept and unfinished cases are not passes, then cancels everything and keeps collected artifacts.

### 16.4 Reviewing results

1. **Executions** (`/executions`): status tabs with counts, search, case-tracking filter, run table, detail drawer with Details / Screenshots / Recordings / Activity, **Reuse brief**, **Open live view**, download the Markdown report.
2. **Findings** (`/bugs`): severity cards, search and filters (severity, run, target), sort by severity/newest; table with stable ID, title/URL, severity, evidence badge, reported time, run status, source agent.
3. Open a finding (`/bugs/<runId>/<bugId>`):
   - evidence tabs: focused recording, screenshot, side-by-side;
   - description, expected vs actual, ordered steps, details (agent, URL, source session, run status);
   - linked test cases;
   - **Create Jira issue** (if configured), **Copy report**, **Open run**;
   - explicit warning that this is an agent observation, not independent verification.
4. **Test cases** (`/scenarios`): choose a run, filter by agent/status, group by agent; open a case drawer to see notes, source, linked findings; **Copy case** or **Save to suite**.

### 16.5 Scenario Discovery journey

1. Open `/scenario-discovery` → **New discovery**.
2. Configure target URL, goal, requirements, role, allowed domains, include/exclude paths, budgets, login permission and exact allowed interaction labels. Optionally supply a test account when login is authorized.
3. Watch exploration: states, executed transitions, untried actions, proposals, blockers, budget usage, completeness (`frontier_exhausted` / `budget_limited` / `blocked` / `cancelled`).
4. Review candidates: read title, preconditions, steps, expected outcome, oracle, source kind, rationale, evidence states; edit and mark **reviewed** (user-confirmed oracle) or reject.
5. Select reviewed candidates → **Validate selected** (starts a normal browser run with frozen definitions); watch validation history and outcome evidence.
6. Select reviewed candidates → **Promote selected** into an existing suite; they arrive as disabled drafts with provenance.
7. **Rediscover / change scope** to propose new/changed candidates without overwriting reviewed assertions; previously observed candidates missed by a partial crawl are listed, not deleted.
8. **Stop exploration** at any time; collected evidence stays.

### 16.6 Regression Suite journey

1. Open `/regression-suites` → **New suite** (name, optional default deployment URL).
2. Add assertions in the editor, or import recorded cases from a run (disabled drafts with provenance), or use **Save to suite** from Test Cases.
3. Review each draft: preconditions, ordered steps, expected outcome, tags, enabled flag. Enabled cases require steps + expected result.
4. Optionally save an encrypted test account and up to 5 fixtures (10 MiB each).
5. **Run suite**: choose deployment URL, select enabled assertions (all or subset), optionally override the account for one run. The selected revision, cases and fixtures are frozen.
6. Watch the execution: per-case statuses, notes and evidence links; a subset pass is explicitly not a full-suite verdict.
7. **Schedule & CI**:
   - set an interval (1–168 hours) and keep the worker running;
   - create a CI token, copy it once, call the trigger endpoint with a unique `requestKey`, poll by `executionId`, gate only on full-suite `passed`.
8. Archive a suite to stop future schedules/CI while keeping history; editing creates a new revision.

### 16.7 Change Impact journey

1. Open **Settings → Integrations**, click **Connect GitHub** and select allowed repositories.
2. Pick a repository and an open pull request (or supply an application URL if GitHub has no deployment).
3. **Analyze pull request**: watch the `analyzing` state; then review:
   - summary, base→head SHAs, changed/affected counts, planned checks;
   - evidence gaps and dependency paths;
   - selected checks with priority, kind, reason, affected files and historical evidence links.
4. Confirm or adjust recommended checks; required checks are locked.
5. Enter/confirm the changed deployment URL (auto-filled from a successful GitHub deployment for the exact SHA when available); optionally enable base comparison and enter a distinct base URL.
6. Optionally attach a test account and fixtures; **Run selected checks**.
7. Open the changed/base runs; once both finish, inspect the before/after table: regression / resolved / unchanged / inconclusive, with evidence links.
8. If capacity prevented the second launch, use **Launch remaining deployment** with the frozen selections and URLs.

### 16.8 Follow-up and reuse

- **Reuse brief** from a run, execution drawer or findings list opens `/exploration?from=<id>` with the earlier prompt prefilled; it creates a new run.
- When a run has ended, the guidance box becomes a follow-up-run link with an optional note.
- Sessions, findings, suites, discoveries and PR analyses are owner-scoped and retained.

### 16.9 Settings

- **Appearance:** light/dark preview and selection, stored in the browser.
- **Testing runtime:** browser engine, storage model, model-key presence, vision on/off; refresh.
- **Test fixtures:** explains per-run fixtures and that there is no shared fixture folder.

---

## 17. API surface

All routes require a Neon Auth session unless noted. All errors are JSON `{ error }` with appropriate status codes (400/401/403/404/409/413/415/422/429/500/502/503).

### 17.1 Core

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/api/auth/[...path]` | Neon Auth handler (sign-up allowlist enforced on `sign-up/email`) |
| GET | `/api/runtime` | Provider configured, browser, bounds, Jira, pricing |
| GET | `/api/sessions` | Owner’s parent runs with counts/usage/cost |
| POST | `/api/sessions` | Start a run (JSON or multipart with fixtures) |
| GET | `/api/sessions/[id]` | Owned session detail |
| GET | `/api/sessions/[id]/live` | Latest live JPEG frame |
| POST | `/api/sessions/[id]/stop` | Stop a run |
| GET | `/api/sessions/[id]/files/[name]` | Whitelisted artifact with Range support |
| POST | `/api/sessions/[id]/guidance` | Send guidance to all/one worker |
| GET | `/api/sessions/[id]/bugs/[bugId]/replay` | Build/serve focused clip |
| GET / POST | `/api/sessions/[id]/bugs/[bugId]/jira` | Jira link / file issue |
| GET | `/api/findings` | Owner’s findings across runs |

### 17.2 Scenario Discovery

| Method | Path |
|---|---|
| GET / POST | `/api/scenario-discoveries` |
| GET | `/api/scenario-discoveries/[id]` |
| PUT | `/api/scenario-discoveries/[id]/candidates` |
| POST | `/api/scenario-discoveries/[id]/validate` |
| POST | `/api/scenario-discoveries/[id]/promote` |
| POST | `/api/scenario-discoveries/[id]/stop` |

### 17.3 Regression Suites

| Method | Path |
|---|---|
| GET / POST | `/api/regression-suites` |
| GET / PUT / DELETE | `/api/regression-suites/[id]` |
| POST | `/api/regression-suites/[id]/import` |
| GET / POST | `/api/regression-suites/[id]/runs` |
| GET | `/api/regression-suites/[id]/runs/[runId]` |
| PUT / DELETE | `/api/regression-suites/[id]/schedule` |
| POST / DELETE | `/api/regression-suites/[id]/ci-token` |
| GET / POST | `/api/regression-suites/[id]/trigger` (Bearer suite token, not user session) |

### 17.4 Change Impact and GitHub

| Method | Path |
|---|---|
| GET / POST | `/api/change-impact` |
| GET | `/api/change-impact/[id]` |
| POST | `/api/change-impact/[id]/run` |
| GET / PUT / DELETE | `/api/integrations/github` |
| GET | `/api/integrations/github/connect` |
| GET | `/api/integrations/github/callback` |
| GET | `/api/integrations/github/repositories` |
| GET | `/api/integrations/github/pulls` |

### 17.5 Important request/response conventions

- **Idempotency:** suite runs, scenario create/validate/promote and CI triggers accept a `requestKey`; replay returns the original result. Suite runs additionally have a DB unique constraint; CI accepts `Idempotency-Key`.
- **Revisions:** suite edits, candidate edits, validation, promotion and archive require the current revision; stale writes return 409.
- **Cross-origin:** suite/scenario mutation routes reject cross-site `Origin`/`Sec-Fetch-Site`.
- **Body limits:** scenario requests 512 KiB; suite fixture uploads 10 MiB each; CI JSON only.
- **Caching:** dynamic routes use `no-store`; list/detail GETs call `connection()` where required by Cache Components.

---

## 18. Configuration and deployment

### 18.1 Environment variables (most important)

| Variable | Default | Purpose |
|---|---|---|
| `LLM_API_KEY` | required | Provider key |
| `LLM_BASE_URL` | `https://iq.ibaseit.com/llm/v1` (IBaseIQ) | OpenAI-compatible base URL |
| `LLM_MODEL` | `coder-fast` | Tool-calling model |
| `LLM_VISION` | `true` | Send screenshots to the model |
| `LLM_INPUT_PRICE_PER_MTOK`, `LLM_OUTPUT_PRICE_PER_MTOK` | unset | Cost estimates |
| `DATABASE_URL` | required | Neon pooled connection |
| `DATABASE_URL_UNPOOLED` | optional | Direct connection |
| `NEON_AUTH_BASE_URL` | required | Neon Auth branch URL |
| `NEON_AUTH_COOKIE_SECRET` | required | 32+ chars; cookie signing and fallback encryption key |
| `CREDENTIALS_KEY` | derived | Encrypts run/suite credentials; web + worker must share |
| `RUNNER_MODE` | `queue` | `queue` or `inline` |
| `MAX_RUNS_PER_DAY` | 10 | Per-user daily runs |
| `MAX_ACTIVE_RUNS` | 2 | Per-user running/queued runs |
| `MAX_WORKERS_PER_USER` | 4 | Planner ceiling per run |
| `MAX_STEPS_PER_RUN` | 80 | Model turns per worker |
| `QA_MAX_WORKERS` | 8 | Global planner ceiling |
| `QA_CONCURRENCY` | 2 | Concurrent worker lanes |
| `MAX_STEPS` | 80 | Base per-worker turns |
| `QA_FOLLOW_UP_WAIT_MIN` | 10 | Minutes a finished worker keeps its browser open |
| `ALLOW_PRIVATE_TARGETS` | `false` | Trusted-machine-only escape hatch |
| `HEADLESS` | `true` | Show/hide Chromium |
| `SIGNUP_ALLOWLIST` | empty | Restrict email/password sign-ups |
| `INTEGRATIONS_KEY` | required for integrations | Dedicated encryption secret, shared by web and workers |
| `APP_URL` | empty | Provider callbacks and evidence links |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | empty | Classic GitHub OAuth App |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` | empty | Slack OAuth app |
| `DATA_DIR` | `./data` | Artifact root |
| `FFMPEG_PATH` | `ffmpeg` | Clip encoder |

### 18.2 Local run

```bash
npm ci
npx playwright install chromium
npm run db:migrate
npm run build && npm start     # web
npm run worker                 # second terminal
```

`RUNNER_MODE=inline` removes the need for the worker for quick development. Add the app origin to Neon Auth trusted domains.

### 18.3 Docker

```bash
docker compose --profile tools run --rm migrate
docker compose up --build -d
```

- `web`: Node 22 slim, FFmpeg, Next standalone build, port `3211` bound to `127.0.0.1`, health check on `/api/runtime`, `qa-data` volume.
- `worker`: Playwright 1.65.2 noble image, FFmpeg, two replicas, same env and volume.
- `migrate`: one-shot profile.
- `tunnel`: optional Cloudflare Tunnel profile.

Data volume holds artifacts and fixtures; Postgres/Neon holds metadata. `docker compose down` keeps the volume; `down -v` deletes artifacts (not Neon data).

### 18.4 Public exposure

The deployment guide covers Oracle Cloud Always Free, GCP e2-micro, Cloudflare Tunnel/named tunnel, Docker operations, Google OAuth production credentials, backups and capacity. Recommended posture:

- keep `ALLOW_PRIVATE_TARGETS=false`;
- set `SIGNUP_ALLOWLIST` unless the beta is intentionally open;
- use HTTPS (tunnel or reverse proxy) and add the origin to Neon Auth;
- keep `.env.local` out of images/source control;
- set per-user quotas appropriate to the host;
- back up the artifact volume and Neon;
- if Jira is enabled, each connected token should be limited to creating issues in its intended project.

---

## 19. Testing and verification

- **Unit tests:** 25 `*.test.ts` files / 159 tests using `node:test` + `node:assert/strict`, run with `tsx`. Coverage includes:
  - scenario config normalization, candidate revisions, review rules, rediscovery, validation results, promotion;
  - suite normalization, import, selection, aggregation, retries, prompt bounds;
  - suite automation intervals, schedules, CI tokens, trigger contract;
  - suite credential encryption/AAD;
  - same-origin mutation validation with Docker public/internal origins and foreign-origin rejection;
  - impact graph resolution, selector bounds/evidence validation, comparison;
  - GitHub OAuth/repository selection, shared integration encryption and authorization/disconnect CAS;
  - Jira connection/run snapshots and filing, Slack OAuth/channel settings and pinned notification lifecycle;
  - replay segments/clips, run start, approved execution, browser scenario policy;
  - LLM usage/pricing.
- **Build gate:** `npm run build` builds Next.js and checks TypeScript.
- **No configured lint/test script in `package.json`;** tests are run ad hoc (`node --import tsx --test lib/*.test.ts` or similar) and behavior changes should be verified in a real browser.
- **Manual verification flows:** sign-in, new run, live workspace, cases, findings, replay, settings; plus the four workflows.
- **Operational self-check:** `GET /api/runtime` must report `configured: true` and `browser: "Chromium"`.

---

## 20. Key design decisions and trade-offs

1. **Evidence over automation.** The system tolerates “blocked” and “incomplete” results rather than producing a green dashboard. This is more honest but means more manual follow-up.
2. **Postgres-only queue.** One less service to operate; no Redis. Trade-off: polling latency and DB load at high concurrency.
3. **JSONB payloads.** Fast feature iteration, flexible nested state; trade-off: some list queries need projected columns/indexes, and payloads can grow.
4. **Filesystem artifacts.** Simple Docker volume, easy local dev, owner-checked routes; trade-off: web and worker must share the volume (unless replaced by object storage).
5. **Two processes, one product.** The web never launches Chromium; workers can scale independently; trade-off: two services to deploy and monitor.
6. **Approved plans bypass replanning.** Stable case IDs and frozen contracts make regression/validation/PR runs comparable; trade-off: a plan cannot adapt mid-execution.
7. **Strict tool contracts.** The model must return exactly one tool call with a fixed JSON shape; invalid output fails the run/plan instead of being guessed. Trade-off: less forgiving with weaker models.
8. **Conservative replanning and result rules.** Failed requires a reported bug; pass requires evidence; suite pass requires every selected case; comparison requires both runs. Trade-off: more non-green outcomes, fewer false greens.
9. **Static impact graph, explicit gaps.** No code execution or instrumentation; the graph is fast and safe but only covers JS/TS imports. Trade-off: framework routing and runtime behavior require browser checks.
10. **Revision + idempotency everywhere.** Safe retries and CI; trade-off: more 409s for clients that do not reload.
11. **Owner-scoped everything.** Multi-user from day one; the worker is the only trusted path that bypasses owner checks, and only for its own job.
12. **Untrusted-content posture.** Pages/emails/files/PR text are never instructions; trade-off: the agent may ignore genuine in-page guidance, which is intentional.

---

## 21. Honest limitations and non-goals

- **Not deterministic replay.** A re-run re-plans/re-executes; it does not replay a recorded network trace.
- **Not instrumented coverage.** No per-test code coverage, no runtime dependency tracing.
- **Not pixel comparison.** Before/after compares case outcomes, not screenshots.
- **Not autonomous assertion healing.** Definitions are frozen; edits create revisions.
- **Not a full-site crawler guarantee.** Discovery is budgeted and permissioned; completeness is explicit and often partial.
- **Not production-user recording.** Sessions are synthetic test runs.
- **No object storage/Redis yet.** Artifacts require a shared volume; live frames require the same host or a shared filesystem.
- **LLM cost and latency.** Long runs consume real tokens; the product estimates cost but does not enforce a dollar cap.
- **LLM provider dependency.** Any OpenAI-compatible tool-calling model works, but quality varies; vision is optional.
- **Private repository disclosure.** Relevant source snippets are sent to the configured model provider; only select repositories approved for that use.
- **mail.tm is a third-party disposable-inbox service.** Availability and deliverability are outside the product.
- **Private beta.** No billing, organizations/RBAC, SSO, audit export, or per-tenant isolation beyond owner IDs.
- **Personal integrations only.** Jira, GitHub and Slack connections belong to one user; shared workspace connections require a future team/RBAC model.
- **Email/password allowlist does not govern Google sign-ups.** Google is controlled by the Neon Auth provider.
- **Older runs may lack case tracking.** The UI labels them “untracked” and never infers passes.
- **No fixed coverage percentage.** The product refuses to display whole-site coverage without a measurable denominator.

---

## 22. Repository map

```
app/
  layout.tsx, page.tsx, globals.css, shadcn.css
  auth/                     sign-in, sign-up, forgot/reset password, shared AuthFrame/AuthCard
  overview/                 dashboard
  exploration/              composer + live workspace
  executions/               run history + drawer
  bugs/                     findings list + finding detail
  scenarios/                recorded test cases
  scenario-discovery/       discovery workspace
  regression-suites/        suite workspace
  change-impact/            PR impact workspace
  settings/                 appearance, runtime, fixtures
  api/                      auth, sessions, findings, runtime, scenarios, suites, impact, GitHub
  qascade/                  client screens, shell, data layer, design-system wrappers, format helpers

components/ui/              31 shadcn primitives (new-york)

lib/
  agent.ts                  orchestration, worker loop, reports
  browser.ts                Playwright wrapper, snapshots, frames, recordings, replay
  tools.ts                  tool schemas, dispatch, labels
  planner.ts                strict submit_plan contract
  discovery.ts              initial page discovery + brief expansion
  store.ts                  sessions, queue, frames, ownership, stale jobs
  worker.ts / ../worker.ts  queue consumer
  llm.ts, pricing.ts        provider client, usage, cost
  safety.ts, targets.ts     SSRF/private-network policy, URL extraction
  credentials.ts            run-account encryption/substitution/redaction
  artifacts.ts, inbox.ts, guidance.ts, jira.ts, replay*.ts
  scenario-*.ts             discovery types/model/policy/explorer/service/runner
  suite-*.ts                suite types/model/service/automation/secrets
  impact-*.ts, github.ts    PR snapshot, graph, selector, store, comparison, OAuth
  approved-execution.ts     executes approved plans without replanning
  run-start.ts              shared run policy/quotas

db/schema.sql               all tables + indexes + upgrade statements
scripts/migrate.mjs         transactional schema application
docs/                       research and design documents
Dockerfile, Dockerfile.worker, docker-compose.yml, DEPLOY.md, SETUP.md, README.md
```

---

## 23. Glossary

| Term | Meaning |
|---|---|
| **Run / session** | One user brief and its execution; parent session owns the report and findings |
| **Worker / agent** | A task-specific child session with its own browser, scope, cases and artifacts |
| **Case** | A planned or approved assertion with a stable ID and an observed outcome |
| **Finding / bug** | An agent-reported defect with evidence; display ID `QAS-…` |
| **Evidence** | Snapshot, screenshot, console/network logs, recording, focused clip, report |
| **Execution plan** | Frozen approved assertions (`change-impact`, `regression-suite`, `scenario-discovery`) executed without replanning |
| **Discovery** | Bounded exploration producing states, transitions, blockers and candidate scenarios |
| **Candidate** | Proposed scenario definition with revision, fingerprint and review status |
| **Validation** | A real browser run of reviewed candidates with frozen definitions |
| **Promotion** | Copying reviewed candidates into a suite as disabled drafts with provenance |
| **Suite** | Versioned set of up to 40 assertions with a target, fixtures and optional account |
| **Execution** | One attempt of a suite, frozen to a revision, cases, target and fixtures |
| **CI token** | Suite-scoped Bearer credential, stored only as a hash |
| **Impact analysis** | A GitHub PR snapshot, dependency graph and selected test plan |
| **Required check** | A historical failed/blocked case or mandatory smoke case that cannot be deselected |
| **Completeness** | Discovery outcome: frontier exhausted, budget-limited, blocked or cancelled — never “whole-site coverage” |

---

*End of document. If code and this document disagree, the code and `db/schema.sql` are authoritative; update this overview with the change.*
