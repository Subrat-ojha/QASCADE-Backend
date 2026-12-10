---
marp: true
theme: default
paginate: true
title: "QASCADE — Autonomous QA for the AI-Native Web"
description: "A multi-agent browser-testing workspace that plans, executes and proves user-visible behavior"
---

# QASCADE

## Autonomous QA for the AI-Native Web

### From a plain-English brief to real browser agents with evidence

Hackathon presentation · December 2026

<!-- Speaker note: Open with the problem, not the stack. QASCADE is not a chatbot that suggests tests; it executes bounded browser work and preserves evidence. -->

---

## The problem

Software teams still face the same QA trade-off:

- **Test everything manually:** slow, repetitive, expensive.
- **Test only what changed:** fast, but misses indirect breakage.
- **Write deterministic E2E tests:** precise, but expensive to create and maintain.
- **Ask an AI to test it:** easy to generate suggestions, hard to trust execution and evidence.

QA knowledge disappears in chat threads, test plans, screenshots and one-off runs.

<!-- Speaker note: The gap is not "more AI suggestions." The gap is trustworthy browser execution tied to explicit expectations. -->

---

## What QASCADE is

A **multi-user AI browser-testing workspace**.

A user supplies:

1. A target URL
2. A natural-language testing brief
3. Optional account, fixtures and constraints

QASCADE then:

1. Inspects the application
2. Expands the brief using observed page content
3. Plans task-specific browser workers
4. Executes bounded browser actions
5. Records cases, findings, screenshots, logs and clips
6. Refuses to call missing evidence a pass

---

## Why this is different

| Typical AI testing demo | QASCADE |
|---|---|
| Generates test ideas | Actually drives Chromium |
| One chat transcript | Durable sessions, cases and artifacts |
| Trusts model output | Server-side contracts and evidence gates |
| Replans silently | Frozen approved plans and stable IDs |
| Always returns something | Explicit blocked / incomplete / error outcomes |
| One generic agent | Isolated task-specific workers |
| Ends with screenshots | Evidence-linked findings and replay clips |

> The core principle: **No evidence, no pass.**

---

## The complete loop

```text
Natural-language brief
        │
        ▼
Discovery of the real application
        │
        ▼
Planner creates workers + hypotheses
        │
        ▼
Isolated Chromium workers execute
        │
        ▼
Structured cases + findings + artifacts
        │
        ▼
Human reviews evidence
        │
        ├── Retest known Jira issues
        ├── Promote scenarios into Regression Suite
        ├── Analyze a GitHub PR with Change Impact
        └── Send run notifications to Slack
```

---

## Application architecture

```text
┌────────────────────────────────────────────────────────────┐
│                    Browser / User Session                  │
│        Next.js 16 + React 19 + shadcn UI + Neon Auth       │
└──────────────────────────────┬─────────────────────────────┘
                               │ HTTPS / authenticated APIs
                               ▼
┌────────────────────────────────────────────────────────────┐
│                      Web Application                       │
│  route handlers, ownership checks, UI, runtime config      │
│  integrations, suites, impact, discovery, artifacts        │
└───────────────┬──────────────────────────────┬─────────────┘
                │ SQL                          │ files
                ▼                              ▼
┌──────────────────────────────┐   ┌──────────────────────────┐
│        Neon Postgres         │   │ Shared artifacts volume  │
│ sessions, jobs, queue,       │   │ screenshots, recordings, │
│ suites, integrations,        │   │ live frames, reports,    │
│ discoveries, credentials     │   │ fixtures, clips          │
└───────────────┬──────────────┘   └──────────────────────────┘
                │ claim jobs
                ▼
┌────────────────────────────────────────────────────────────┐
│                    Queue Worker Process                    │
│ orchestration, planning, worker lanes, cancellation,       │
│ heartbeat, Jira sync, suite aggregation                    │
└───────┬───────────────────────┬───────────────────────┬────┘
        │                       │                       │
        ▼                       ▼                       ▼
┌───────────────┐      ┌─────────────────┐      ┌────────────────┐
│ Playwright    │      │ OpenAI-compatible│      │ Provider APIs  │
│ Chromium      │      │ model endpoint   │      │ Jira/GitHub/   │
│ one per lane  │      │ tool calls       │      │ Slack          │
└───────────────┘      └─────────────────┘      └────────────────┘
```

---

## Technology choices

| Layer | Choice |
|---|---|
| Web | Next.js 16 App Router, React 19, TypeScript |
| UI | shadcn/ui, Tailwind CSS 4 |
| Auth | Neon Auth |
| Database | Neon Postgres, raw SQL via `pg` |
| Queue | Postgres `qa_jobs` with `FOR UPDATE SKIP LOCKED` |
| Browser | Playwright 1.65 Chromium |
| Model | Any OpenAI-compatible tool-calling endpoint |
| Video | Per-tab WebM + FFmpeg focused clips |
| Deployment | Docker Compose web + worker replicas + migrate + optional tunnel |
| Artifacts | Shared Docker volume |

---

## How a run works

### 1. Submission

The authenticated API validates the target and brief, applies quotas, writes a parent session and enqueues a job.

### 2. Discovery

A recorded Chromium visit inspects the first target. The model expands the brief using the observed page.

### 3. Planning

A strict planner creates **1–8 task-specific workers** with up to **16 cases each**. Every case starts as an unobserved hypothesis.

### 4. Execution

Each worker receives:

- its own Chromium process and browser context
- its own artifacts, account/inbox and turn budget
- a narrow browser tool schema
- one page action per turn

---

## Agent isolation and control

```text
Parent run
  ├── Worker A ── Chromium A ── account/inbox A ── artifacts A
  ├── Worker B ── Chromium B ── account/inbox B ── artifacts B
  ├── Worker C ── Chromium C ── account/inbox C ── artifacts C
  └── Worker D ── Chromium D ── account/inbox D ── artifacts D
```

Why it matters:

- independent browser state
- no cross-worker account races
- bounded concurrency
- per-worker logs and evidence
- cancellation and heartbeat handling
- one supplied account forces one owning worker

The model acts through tools. The server validates and executes every action.

---

## Evidence is the product

A finding requires:

1. `begin_reproduction`
2. at least one real browser action
3. `report_bug`
4. a short postroll

A case cannot pass from a click alone. A failed case requires a confirmed finding. An unfinished case becomes blocked, not passed.

Artifacts include:

- focused issue clips
- screenshots
- console/network logs
- live frames
- Markdown reports
- source-worker links

---

## Product surface

QASCADE is not one demo screen. It has six connected workflows:

1. **One-off browser run** — explore and test a brief.
2. **Findings and replay** — review evidence-linked defects.
3. **Jira workflow** — retest known issues, comment outcomes, file new findings.
4. **Change Impact** — analyze a GitHub PR, select affected checks and compare base/head behavior.
5. **Scenario Discovery** — explore states, review candidates and promote approved scenarios.
6. **Regression Suite** — repeat reviewed assertions manually, on a schedule or from CI.

---

## Live proof from the current build

A real Jira-linked run against `resumexpert.ai`:

- 4 planned agents
- 28 tracked cases
- 163 model calls
- existing Jira issues retested
- retest comments written with evidence links
- new issues **KAN-7** and **KAN-8** filed

A live Regression Suite:

- 4 enabled checks
- **3 passed**
- **1 failed**
- **0 blocked**
- **0 unverified**

The failure was a real footer-link defect, not a fabricated green result.

![Regression Suite live execution](assets/regression-suite-live.png)

---

## Security and reliability

### Ownership

Every session, finding, suite, scenario, discovery, artifact and integration connection is owner-scoped.

### Credentials

- AES-256-GCM authenticated encryption
- owner/provider-bound AAD
- dedicated `INTEGRATIONS_KEY`
- per-run passwords redacted and deleted when the run ends
- CI tokens stored only as hashes

### Safety

- SSRF validation at URL and DNS level
- redirect and subresource checks
- private targets opt-in only
- cross-origin mutation protection
- Docker-aware same-origin validation using `APP_URL`

---

## Deployable, not slideware

Docker Compose:

- web process
- two worker replicas
- migration job
- optional Cloudflare tunnel
- healthcheck
- shared artifact volume
- Neon Postgres for state and queue

Verified now:

- web healthy on `localhost:3211`
- two workers running
- schema applied
- live run, Jira write-back and Regression Suite executed
- production Next.js build passes
- **159/159 tests pass**
- TypeScript passes

---

# Flexing points

## What judges should remember

---

## Flex 1 — Real agents, real browsers

This is not a mocked demo or generated test list.

Each worker launches Chromium, performs browser actions, records evidence and persists the result.

---

## Flex 2 — End-to-end ownership of the loop

QASCADE spans:

```text
discovery → planning → browser execution → case evidence
→ findings → replay → Jira → regression → change impact
```

Most demos stop at “here is a generated test plan.” QASCADE reaches a reviewable outcome.

---

## Flex 3 — Evidence gates prevent greenwashing

- no evidence, no pass
- no focused reproduction, no replay
- complete does not mean passed
- a subset pass is not a full-suite pass
- blocked and unverified results stay visible

This is a product principle enforced in code.

---

## Flex 4 — Multi-agent isolation

Parallel workers do not share a browser or account by default. Each worker has its own Chromium, artifacts, inbox and turn budget.

That is a real execution architecture, not a prompt with “act as four testers.”

---

## Flex 5 — More than one workflow

One-off runs, findings, Jira retests, PR Change Impact, Scenario Discovery and Regression Suite share the same underlying execution engine.

That shows platform thinking, not a single-use feature.

---

## Flex 6 — Security is architectural

Owner checks, encrypted credentials, SSRF guards, CI token hashing, cross-origin validation and private artifact routes are implemented boundaries.

---

## Flex 7 — Honest failure semantics

A failing demo is acceptable—and often stronger.

QASCADE reports:

- passed
- failed
- blocked
- incomplete
- error

without forcing a green dashboard.

---

## Flex 8 — Engineering depth

- Postgres queue with skip-locked claiming
- heartbeat and stale-job recovery
- revisioned suite definitions
- immutable execution snapshots
- idempotent CI triggers
- refresh-token CAS
- Jira/ADF plain-text safety
- Slack run-start configuration pinning
- Docker health and migration behavior

---

## Flex 9 — It is shipped in the repo

Not just an idea diagram.

- Next.js application
- worker process
- database schema
- Docker deployment
- integration routes
- tests
- documentation
- presentation and Q&A

---

## Flex 10 — The thesis is defensible

> AI can explore and execute browser work, but trust comes from bounded tools, frozen contracts and evidence.

That is a mature AI-product thesis, not “the model will figure it out.”

---

# Limitations

## What QASCADE does not claim

---

## Probabilistic execution

The browser is real and the model is probabilistic. QASCADE is auditable, not deterministic. The same suite can produce different observations on a different run.

## Not full coverage

A passing run verifies only selected cases and observed behavior. It does not prove the application is defect-free.

## Not deterministic replay

Regression suites re-execute reviewed assertions through agents. They do not replay recorded network traffic or guarantee pixel-identical output.

## No instrumented coverage or pixel diff

Change Impact uses a static JS/TS dependency graph plus semantic/historical selection. It is not runtime code coverage. There is no visual baseline verdict.

## No automatic healing or test quarantine

A broken assertion must be reviewed and edited by a human. The model cannot silently weaken expected behavior.

## No native mobile, API, security or load testing

It tests web user interfaces in Chromium. It is not a mobile-device farm, API test runner, penetration-testing tool or traffic generator.

---

## Operational limitations

- LLM cost and latency are real; there is no hard dollar cap.
- Chromium and worker concurrency consume memory.
- The queue is single-attempt; a crashed run becomes an error rather than resuming.
- Artifacts require a shared volume for multiple hosts.
- Discovery inspects only the first target and is not a full-site crawler.
- There is no organization-wide audit export or global release gate.

---

## Product limitations

- Personal integrations only; no team-owned Jira/GitHub/Slack connections yet.
- No billing, SSO, RBAC, audit log or organization model.
- Change Impact is user-initiated; no GitHub webhook or PR check write-back yet.
- Jira does not automatically change issue status; it comments with evidence.
- Slack notifications are run-level, not per-finding.
- Regression Suite does not currently export to Playwright, JUnit or Cypress.

---

## The honest promise

QASCADE does not promise “zero bugs.”

It promises:

> Bounded browser work, explicit evidence, conservative outcomes and a reviewable trail.

---

# Hackathon pitch

## Three-minute version

---

## 0:00–0:30 — Problem

“Every team needs regression testing. Most teams either test everything, test too little, or maintain expensive selector scripts. AI can generate test ideas, but generated ideas are not evidence.”

---

## 0:30–1:15 — Solution

“QASCADE takes a URL and a brief, inspects the app, plans task-specific browser agents, and runs them in isolated Chromium workers. Every case and finding has evidence. The system refuses to call missing evidence a pass.”

---

## 1:15–2:00 — Demo

Show:

1. Live run with cases and logs.
2. A finding with focused evidence.
3. Jira retest write-back.
4. Regression Suite with **3 passed / 1 failed**.

Emphasize: the failure is real and useful.

---

## 2:00–2:30 — Architecture and flex

“Postgres queue, separate workers, Playwright Chromium, OpenAI-compatible tool calling, Neon Auth, encrypted owner-scoped integrations, Docker deployment, 159 passing tests.”

---

## 2:30–3:00 — Close

“Judges should remember two things: QASCADE executes real browser work, and it is honest about what it proved. No evidence, no pass.”

---

# Demo script

## Before the presentation

- Start web and worker containers.
- Confirm the app is healthy.
- Open a completed run with a clear finding.
- Keep a ready Regression Suite execution.
- Do not depend on live external actions during the pitch.
- Have a recorded screenshot or report as fallback.

## Demo sequence

1. Open **Overview** and show the workspace is multi-user.
2. Open a completed run.
3. Show the planned workers and case ledger.
4. Open a finding and play its evidence.
5. Show the Jira retest summary or Jira comment.
6. Open **Regression Suite**.
7. Open the execution and show **3 passed / 1 failed**.
8. Explain why a failed check is more trustworthy than a fake green suite.

---

## Judge questions: quick answers

### Is this just an LLM wrapper?

No. The server owns planning validation, queueing, browser isolation, evidence gates, ownership, storage, quotas and artifacts. The model is one component.

### Can it guarantee no regressions?

No. It verifies selected behavior in a real environment and reports evidence. It does not prove universal correctness.

### Why not use Playwright?

Use Playwright where deterministic code tests fit. QASCADE handles natural-language, exploratory, evidence-oriented browser work and AI-assisted change analysis.

### What is technically hardest?

Coordinating probabilistic planning with deterministic safety, persistence, ownership, browser isolation and honest result semantics.

### What is the biggest limitation?

Trust calibration: making the results useful without implying more certainty than the evidence supports.

### What is next?

Team-owned suites, RBAC/audit, deterministic replay for selected flows, richer CI reporting, object storage and flake analytics.

---

# Appendix

## Core runtime files

| Area | Files |
|---|---|
| Agent orchestration | `lib/agent.ts`, `lib/planner.ts`, `lib/discovery.ts` |
| Browser and tools | `lib/browser.ts`, `lib/tools.ts` |
| Queue and persistence | `lib/store.ts`, `lib/worker.ts`, `worker.ts` |
| Safety | `lib/safety.ts`, `lib/request-origin.ts` |
| Integrations | `lib/integrations.ts`, `lib/jira*.ts`, `lib/github.ts`, `lib/slack.ts` |
| Workflows | `lib/impact-*.ts`, `lib/scenario-*.ts`, `lib/suite-*.ts` |
| UI | `app/qascade/` |
| Schema | `db/schema.sql` |
| Deployment | `Dockerfile`, `Dockerfile.worker`, `docker-compose.yml` |

## Key database tables

- `qa_sessions`
- `qa_jobs`
- `qa_jira_issues`
- `qa_guidance`
- `qa_run_credentials`
- `qa_integration_connections`
- `qa_integration_oauth_states`
- `qa_integration_notifications`
- `qa_change_impacts`
- `qa_regression_suites`
- `qa_regression_suite_runs`
- `qa_scenario_discoveries`

## Verification snapshot

- 159/159 tests pass
- TypeScript passes
- Next.js production build passes
- Docker web healthy
- Two workers running
- Live Jira-linked run completed
- Live Regression Suite execution completed
- 3 passed, 1 failed, 0 blocked, 0 unverified

## Companion documentation

- [`QASCADE_PRESENTATION_QA.md`](QASCADE_PRESENTATION_QA.md) — 165 broad Q&A answers
- [`REGRESSION_SUITE_PRESENTATION.md`](REGRESSION_SUITE_PRESENTATION.md) — Regression Suite deep-dive deck
- [`PRODUCT.md`](PRODUCT.md) — product scope
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — technical architecture
- [`../PROJECT_OVERVIEW.md`](../PROJECT_OVERVIEW.md) — implementation reference
