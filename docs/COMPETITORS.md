# QASCADE — competitive positioning

> **Important:** this is a positioning document, not an independent benchmark. Competitor
> capabilities, pricing and roadmaps change constantly, and no head-to-head evaluation was
> run for this document. The comparison below is **category-level** and deliberately
> conservative. Verify any vendor claim before using this externally. Examples of vendors are
> illustrative, not a feature audit.

## 1. The short version

QASCADE is not trying to be a better scripted test runner. It is trying to be a better
**first-pass exploratory testing teammate**:

- It plans a team from the task instead of asking you to author flows.
- It uses a real browser and a real disposable account when needed.
- It gates results on evidence, so “passed” and “failed” mean something.
- It produces a focused clip of the reported defect instead of a 20-minute recording.
- It runs on your infrastructure, with your model key, your Postgres and your storage.

The trade-off is intentional: QASCADE is probabilistic, exploratory and review-oriented. It is
weaker than a deterministic E2E suite at exact regression verification, CI gating and
repeatable assertions. The right comparison is “what do you use for the first pass on a build
you don’t have scripts for?” — not “can it replace Playwright in CI?”

## 2. The landscape

| Category | How it usually works | Typical strengths | Typical limits | Where QASCADE differs |
|---|---|---|---|---|
| **Manual exploratory QA** | A person opens the app, follows a brief, takes notes and screenshots | Best judgment, context and creativity; finds “unknown unknowns” | Slow, expensive, inconsistent; evidence is scattered; reruns start over | Agent executes the first pass in parallel; every action, screenshot, log and clip is retained; still needs a human to judge |
| **Scripted E2E frameworks** — Playwright, Cypress, Selenium | Engineers write selectors and flows; CI runs them | Deterministic, fast, precise, good regression signal | Authoring and maintenance cost; coverage lags product; selector brittleness; only checks what was scripted | No scripts to author; task-derived exploration; evidence per run; weaker as a deterministic gate |
| **Record-and-playback / low-code** — e.g. Testim, mabl, Katalon, Autify | A person records a flow in a tool; the tool replays it with some self-healing | Lower authoring cost than code; business-user friendly; good regression suites | Still requires a defined flow; replay can drift; exploratory discovery is limited | The model explores and plans; cases are hypotheses, not recorded scripts; results are one-off evidence |
| **AI browser agents / autonomous QA** — e.g. QA.tech, Momentic, Meticulous and similar | An LLM drives a browser from a goal; the vendor wraps planning, execution and reporting | No scripts; natural-language input; can explore | Output quality varies; “passed” can be a claim; evidence may be a long video or a summary; data path is often vendor-hosted | Hard evidence gates; focused clips; per-worker isolation; self-hosted/BYO model; explicit blocked/not-applicable states |
| **Synthetic monitoring / APM** — e.g. Checkly, Datadog Synthetics, BrowserStack | Scheduled checks on known journeys; alerts on failures | Great for uptime and known critical paths; alerting integrations | Does not discover new flows; checks are authored; little exploratory value | Explores a new build on demand; finds candidate issues outside the scripted path |
| **Security testing / bug bounty** | Humans or scanners probe for vulnerabilities | Deep adversarial coverage; exploit validation | Different goal; expensive; not a product QA pass | Out of scope by design: no destructive, load or security probing |

The adjacent tools named above are examples of the category, not a claim about their current
feature set. Several of them also offer AI-assisted authoring, self-healing and cloud grids;
QASCADE’s distinction is the **evidence model and operating model**, not the mere presence of an
LLM.

## 3. The differences that matter

### 3.1 Evidence-gated results instead of model confidence

Many AI testing products ultimately ask you to trust a model’s summary. QASCADE enforces:

- a failed case must link at least one bug already reported in that worker session;
- a bug requires `begin_reproduction`, at least one successful browser action, and a report
  while the failure is visible;
- a replay requires a valid reproduction interval with existing source videos;
- unfinished cases become `blocked`, never `passed`;
- raw console errors and HTTP 4xx/5xx are notes, not findings.

This is stricter than a “confidence score” and it changes the review conversation: instead of
“the agent says it passed,” the reviewer asks “what did the agent actually observe?”

### 3.2 Task-derived workers instead of fixed personas

The planner receives the original request plus a discovery-informed brief and must call
`submit_plan` exactly once. It chooses 1–8 workers, each with an exclusive scope and 1–16
observable cases. It is explicitly told that the cap is not a staffing target, that one worker
is correct for a narrow task, and that it must not duplicate assertions to fill slots.

This avoids the common pattern of a fixed “smoke / regression / mobile / accessibility” cast
that runs regardless of the brief. It also means the plan changes with the task — a file-upload
brief and a checkout brief produce different teams.

### 3.3 Isolation that is actually exercised

Each worker gets a separate Chromium process and context, its own recordings, and — when the
flow needs an account — its own disposable inbox and synthetic identity. The system prompt
forbids reusing another worker’s credentials, mutating a shared account, or spending another
worker’s quota. If the user supplies one authorized account, only the first worker may use it.

This matters for realistic multi-user flows and for clean evidence. It also costs memory; the
default concurrency is two lanes for a reason.

### 3.4 Focused issue clips, not full-session footage

A bug’s clip is built from the interval between the first browser action after
`begin_reproduction` and the report (plus a 1.2 s postroll). If the action spans tabs, segments
are concatenated. If the boundaries are missing or invalid, the UI says so and shows no video.
It never falls back to the full session.

This is a small feature with a large review effect: the reviewer sees the reported defect, not
the entire exploration. It also makes the clip a stronger artifact for a ticket.

### 3.5 Honest coverage semantics

QASCADE distinguishes:

- `passed` — observed expected behavior;
- `failed` — observed a real discrepancy, linked to a confirmed report;
- `blocked` — could not establish the outcome (missing fixture, login wall, captcha, payment);
- `not_applicable` — positive evidence the assertion is outside the product/authorized scope;
- `pending` / `running` — not resolved.

Many tools collapse everything that did not fail into “passed.” QASCADE refuses to. The
dashboard, case ledger and report all show blocked and unresolved separately, and a completed
session is explicitly not a pass verdict.

### 3.6 Self-hosted, provider-neutral operating model

| Concern | QASCADE choice |
|---|---|
| Model | Any OpenAI-compatible `/chat/completions` endpoint with tool calls; bring your own key |
| Queue | `qa_jobs` in Postgres; no Redis/BullMQ |
| State | Postgres JSONB + summary columns; no ORM |
| Artifacts | Shared filesystem volume; no S3 dependency |
| Live view | Polled JPEG frames; no WebSocket/SSE service |
| Agent framework | Custom loop; no LangChain/Vercel AI SDK |
| Deployment | One web container + one worker container + Postgres |

For a team that wants a private beta on a laptop or a single VM, this is a much smaller
operational surface than a typical SaaS QA platform. The cost is that horizontal scaling beyond
one shared volume requires replacing the artifact layer.

### 3.7 Fixtures and real file outputs

A run can carry up to five fixtures (10 MiB each). Workers can extract text from DOCX, PDF,
TXT, JSON, CSV, MD and HTML, upload the real file through a file chooser, list completed
downloads, and read the actual exported content. A download notification alone is not accepted
as proof of correct output.

This is a meaningful difference for document-heavy products, where “the upload worked” is not
the same as “the generated PDF contains the right values.”

### 3.8 Safety boundaries built into the path

- Target URLs are restricted to HTTP/HTTPS; localhost, private/reserved IPs, `.local`,
  `.internal` and metadata hosts are rejected, including DNS results.
- The worker browser routes every page load, redirect, subresource and WebSocket through a
  safety check.
- Every artifact, frame, replay and stop call is ownership-checked.
- Per-user quotas bound runs/day, active runs, workers/run and turns/worker.
- Page, email and artifact text is treated as untrusted content under test, never instructions.

No tool is “safe” by default, but these are concrete boundaries rather than a marketing claim.

## 4. Where alternatives are the better choice

Being honest about this is part of the positioning:

| If you need… | Use… | Why |
|---|---|---|
| A deterministic gate on every PR | Playwright/Cypress + CI | Reproducible assertions, fast feedback, no model variance |
| Broad regression coverage of known flows | A scripted or low-code suite | Cheaper per run at scale; explicit expected values |
| Visual diffing at pixel level | A visual regression tool | QASCADE compares suite assertion viewports, without automatic visual CI gates |
| Uptime and alerting | Synthetic monitoring | Scheduled, integrated with on-call |
| Native mobile app testing | A device cloud | QASCADE is web/Chromium only |
| Load, stress or security testing | Specialized tools | QASCADE explicitly avoids destructive/load/security probing |
| Enterprise governance (SSO, RBAC, audit, SLAs) | An established platform | QASCADE has no org model, billing or audit log |
| A fully managed, zero-ops service | A SaaS QA vendor | QASCADE expects you to run Postgres, a worker and a volume |

## 5. Decision guide

**QASCADE is a good fit when:**

- you have a staging/preview URL and no maintained E2E suite for the new flow;
- you want a structured first pass before a release, not a permanent CI gate;
- the review needs screenshots, logs and a short clip per finding;
- the app has signup, uploads, exports or multi-step journeys that are tedious to script;
- you want your model key, your database and your artifacts to stay on your infrastructure;
- you can tolerate probabilistic coverage and a human review step.

**QASCADE is a poor fit when:**

- the requirement is “block the merge on these 200 deterministic assertions”;
- the team needs pixel-perfect visual comparison;
- the app is native mobile, desktop, or behind a hard captcha/payment wall;
- the test must run at large parallel scale with strict SLAs;
- compliance requires SSO, RBAC, audit trails and a vendor SLA today.

## 6. Positioning statements

Use these carefully; they are defensible from the code, not measured marketing claims:

- “QASCADE is an AI browser-testing workspace that plans a task-specific team, drives real
  Chromium workers, and gates every result on recorded evidence.”
- “It is built for the first exploratory pass on a build you don’t have scripts for — not for
  replacing your deterministic CI suite.”
- “Every finding is tied to a recorded reproduction interval, and the UI shows a focused clip
  only when that interval and its source videos are valid.”
- “Blocked is a first-class outcome. QASCADE does not turn an unverified case into a pass.”
- “Bring your own OpenAI-compatible model; run the web app and worker on your own machine.”

## 7. Claims to avoid

Do not put these in a deck or README without evidence:

- “Finds all bugs” or “guarantees coverage.” The planner produces hypotheses; coverage is
  bounded by the brief, discovery and turn budget.
- “Replaces manual QA” or “replaces Playwright.” It complements both; the product explicitly
  says findings need human review.
- “100% reproducible bug clips.” A clip is evidence of one observed run, not proof of
  deterministic reproduction.
- “Better than <named competitor>.” No benchmark exists. Compare on the dimensions above and
  let the buyer validate.
- “Enterprise-ready.” There is no SSO, RBAC, audit log, billing or SLA in this repo.
- “Scans for security issues.” The system prompt forbids security probing, destructive actions,
  load testing and purchases.

## 8. The honest bottom line

QASCADE’s edge is not that it uses an LLM — many tools do. Its edge is the **combination** of:

1. task-derived multi-worker planning,
2. isolated real-browser execution,
3. hard evidence gates,
4. focused, defect-only clips,
5. honest blocked/unresolved semantics,
6. a self-hosted, provider-neutral architecture.

For a small team that wants a reviewable first pass without authoring a suite, that combination
is meaningfully different. For a team that needs deterministic regression at scale, a scripted
suite is still the right tool — and QASCADE should not pretend otherwise.
