# QASCADE documentation

> Private-beta, multi-user AI browser testing. A signed-in user submits a URL and a
> natural-language brief; task-specific Playwright workers plan and execute browser tests in
> isolated Chromium browsers, then save case outcomes, findings, screenshots, console/network
> logs and focused issue clips per account.

These documents describe the code in this repository as of December 2026. The product is a
private beta: everything here reflects what is implemented, not a roadmap promise. For the
deep single-file code walkthrough, see [`PROJECT_GUIDE.md`](PROJECT_GUIDE.md). For the
complete product and engineering reference, see [`PROJECT_OVERVIEW.md`](PROJECT_OVERVIEW.md).
For setup and deployment, see [`../SETUP.md`](../SETUP.md) and [`../DEPLOY.md`](../DEPLOY.md).

## Read this first

| If you want to understand… | Read |
|---|---|
| The problem QASCADE solves, who it is for, and what it deliberately is not | [PRODUCT.md](PRODUCT.md) |
| How QASCADE compares with manual QA, scripted E2E, low-code tools and other AI browser agents | [COMPETITORS.md](COMPETITORS.md) |
| What happens from the moment a brief is submitted to the moment a finding is replayed | [HOW-IT-WORKS.md](HOW-IT-WORKS.md) |
| Frontend, backend, database, browser engine, security, APIs and deployment | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Hackathon pitch covering the whole application, architecture, live proof, limitations and flexing points | [HACKATHON_PRESENTATION.md](HACKATHON_PRESENTATION.md) |
| Regression Suite concepts, user journey, architecture and a ready presentation | [REGRESSION_SUITE_PRESENTATION.md](REGRESSION_SUITE_PRESENTATION.md) |
| Broad presentation Q&A for the complete QASCADE application | [QASCADE_PRESENTATION_QA.md](QASCADE_PRESENTATION_QA.md) |
| Deep technical, security, scale and hostile-question preparation | [QASCADE_DEEP_QA.md](QASCADE_DEEP_QA.md) |
| Deeper Regression Suite-specific Q&A | [REGRESSION_SUITE_QA.md](REGRESSION_SUITE_QA.md) |

## The one-paragraph model

The Next.js web app authenticates the user, validates the target URL and brief, writes a
parent session to Neon Postgres, and enqueues a job. A separate worker process claims the job
with `FOR UPDATE SKIP LOCKED`, opens the target in a recorded Chromium browser for discovery,
asks an OpenAI-compatible model to expand the brief, then asks a strict planner to produce
1–8 task-specific workers with test cases. Each worker lane gets its own Chromium process,
browser context, account/inbox, artifacts and turn budget. The model acts through a narrow
tool schema, one page action per turn, and records cases and bugs through evidence gates.
On browser close, per-tab videos finalize; the parent consolidates duplicate findings, writes
Markdown reports, and the web UI polls Postgres and the shared data volume. Focused issue
clips are cut with FFmpeg on first view.

## At a glance

| Area | Current implementation |
|---|---|
| Web | Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4 |
| Auth | Neon Auth (email/password + Google) |
| Database | Neon Postgres, raw SQL through `pg`; no ORM |
| Queue | `qa_jobs` table in Postgres |
| Browser | Playwright 1.65 Chromium, one process per worker |
| Model | Any OpenAI-compatible `/chat/completions` endpoint with tool calls |
| Video | Playwright per-tab recordings, FFmpeg for focused clips |
| Artifacts | Shared `data/` volume (Docker volume in production) |
| Deployment | `npm` locally or Docker Compose (web + worker + migrate + optional tunnel) |
| Run modes | `queue` (default, separate worker) or `inline` (web process runs everything) |

## The invariants that define the product

These are enforced in code, not just copy:

1. **No evidence, no pass.** A case cannot be marked `passed` from a click alone; the worker
   must record observed evidence, and unfinished cases become `blocked`, never passed.
2. **No confirmed user-visible failure, no bug.** A raw 4xx/5xx or console error is not a
   finding by itself.
3. **No focused reproduction, no replay.** A bug requires `begin_reproduction`, at least one
   successful browser action, then `report_bug`. The UI never substitutes full-session
   footage when that interval is missing.
4. **No Postgres record, no run.** Session state, ownership, quotas and queue state live in
   Postgres; the data volume stores proof, not authority.
5. **Plan ≠ result.** Planner output is a set of unobserved hypotheses. Every case starts
   `pending`; every worker starts `queued`.
6. **`complete` ≠ passed.** A completed run can contain failed, blocked, unresolved and
   not-applicable cases.

## Repository map

```text
app/
  api/                 route handlers (sessions, findings, runtime, files, live, replay, auth)
  qascade/             QASCADE UI (client components, polling, screens)
  auth/                sign-in / sign-up / password reset
  overview/            dashboard page
  exploration/         composer + live workspace
  executions/          run table and detail drawer
  scenarios/           read-only case ledger
  bugs/                findings list and detail
  settings/            appearance and runtime information
lib/
  agent.ts             orchestration, worker loop, consolidation, reports
  planner.ts           strict submit_plan contract and validation
  discovery.ts         pre-planning browser visit and brief expansion
  browser.ts           Playwright wrapper: snapshots, actions, recordings, replay timing
  tools.ts             tool schemas, dispatch and UI labels
  store.ts             Postgres persistence, queue, ownership, frames, stop
  safety.ts            SSRF checks
  targets.ts           URL/domain extraction
  artifacts.ts         fixture/download text extraction
  replay.ts            replay segment validation
  replay-clip.ts       FFmpeg issue-clip generation
  llm.ts               OpenAI-compatible client
  worker.ts            queue worker loop
db/schema.sql          qa_sessions + qa_jobs
worker.ts              worker entry point
```

## Status vocabulary

| Object | Values |
|---|---|
| Session | `running` → `complete` / `stopped` / `error` |
| Worker | `queued` → `running` → child status |
| Test case | `pending` → `running` → `passed` / `failed` / `blocked` / `not_applicable` |
| Job | `queued` → `running` → `complete` / `error` / `cancelled` |

## Where the documentation lives

- [`PRODUCT.md`](PRODUCT.md) — problem, users, capabilities, principles, scope.
- [`COMPETITORS.md`](COMPETITORS.md) — category-level positioning and honest trade-offs.
- [`HOW-IT-WORKS.md`](HOW-IT-WORKS.md) — the full lifecycle plus a UI reading guide.
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — frontend/backend internals, APIs, security, deployment.
- [`HACKATHON_PRESENTATION.md`](HACKATHON_PRESENTATION.md) — whole-product hackathon pitch: architecture, runtime lifecycle, evidence model, flexing points, limitations, 3-minute pitch and demo script.
- [`REGRESSION_SUITE_PRESENTATION.md`](REGRESSION_SUITE_PRESENTATION.md) — slide-by-slide Regression Suite presentation, architecture diagram, live demo evidence and speaker notes.
- [`QASCADE_PRESENTATION_QA.md`](QASCADE_PRESENTATION_QA.md) — broad presentation Q&A for the complete application: product, run lifecycle, evidence, AI, security, integrations, workflows, CI, architecture, deployment and limitations.
- [`QASCADE_DEEP_QA.md`](QASCADE_DEEP_QA.md) — deep technical drill-down: orchestration internals, AI quality, security boundaries, data model, scale, business and hostile questions.
- [`REGRESSION_SUITE_QA.md`](REGRESSION_SUITE_QA.md) — deeper Regression Suite-specific Q&A appendix.
- [`PROJECT_GUIDE.md`](PROJECT_GUIDE.md) — the long-form codebase study guide.
- [`PROJECT_OVERVIEW.md`](PROJECT_OVERVIEW.md) — complete product and engineering reference.
- [`regression-suite-research.md`](regression-suite-research.md) — evidence base and vendor comparison for the design.
- [`change-impact-research.md`](change-impact-research.md) — evidence and recommendation for Change Impact.
- [`scenario-discovery-research.md`](scenario-discovery-research.md) — Scenario Discovery competitor findings and recommendation.
- [`scenario-discovery-agents-research.md`](scenario-discovery-agents-research.md) — agent-based Scenario Discovery competitor research.
- [`scenario-discovery-coverage-research.md`](scenario-discovery-coverage-research.md) — Scenario Discovery and coverage-gap research.
- [`scenario-discovery-design.md`](scenario-discovery-design.md) — recommended Scenario Discovery design.
