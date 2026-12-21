# QASCADE — product overview

> **One-liner:** QASCADE turns a URL and a plain-English testing brief into a team of
> evidence-driven browser agents that actually use the app, record what they observed, and
> hand you reviewable cases and bug clips instead of a pass/fail claim.

## 1. The problem

Modern product teams ship web changes faster than manual QA can keep up with. The common
alternatives all leave a gap:

- **Manual exploratory testing** finds real user-visible problems, but it is slow, depends on
  who is testing, and leaves inconsistent evidence. Re-running the same exploration later is
  effectively starting over.
- **Scripted end-to-end tests** (Playwright, Cypress, Selenium) are precise and repeatable, but
  someone has to write and maintain every selector and flow. Coverage lags behind the product,
  and a small UI change can break tests that are not actually catching a user-facing defect.
- **Record-and-playback / low-code tools** lower the authoring cost, but still assume someone
  defines the flow in advance. They are strongest at regression, not at discovering unknown
  problems in a new build.
- **AI browser agents** can explore without scripts, but many of them produce a confident
  summary with weak provenance: a screenshot, a claim, or a 20-minute recording. It is hard to
  tell what was actually executed, what was blocked, and whether a “passed” case was ever
  observed.
- **Monitoring and synthetic checks** tell you a known flow is up. They do not explore a new
  feature, a signup journey, a file upload, or an edge case nobody thought to script.

The result: teams either ship with thin exploratory coverage, or they spend engineering time
maintaining a test suite that still does not answer “did a real user hit a real problem in this
build?”

## 2. The QASCADE approach

QASCADE is an **AI browser-testing workspace**, not a test-suite generator and not a monitoring
tool. A run follows five product-level steps:

1. **Describe the test.** The user submits a target URL and a brief such as “test sign-up,
   validation and the first project flow; do not submit payments.”
2. **Discover the app.** QASCADE opens the target in a real recorded Chromium browser, captures
   an accessibility snapshot and screenshot, and expands the brief into a concrete testing
   plan brief. Unvisited features stay explicitly conditional.
3. **Plan a team.** A strict planner emits 1–8 task-specific workers, each with an exclusive
   scope and 1–16 observable test cases. A narrow task gets one worker; a broad task can split
   independent risks. There is no fixed persona list or target bug count.
4. **Execute with evidence.** Each worker runs its own Chromium process and context, its own
   account/inbox, its own artifacts, and a bounded number of model turns. The model can only
   act through a narrow browser/evidence toolset, one page action per turn.
5. **Review the record.** Cases, findings, screenshots, per-tab recordings, console/network
   logs, live frames and focused bug clips are saved and shown per account. A completed run is
   a lifecycle state, not a pass verdict.

## 3. Who it is for

QASCADE is designed for teams that need a **fast, low-setup first pass** over a real web app:

- **Small product teams and founders** who cannot dedicate a QA engineer to every release and
  want a structured exploration before shipping.
- **QA engineers** who want an agent to do the first reconnaissance pass, surface candidate
  findings with evidence, and leave a recorded trace they can review.
- **Agencies and freelancers** testing a client’s staging or preview environment and needing a
  shareable report with screenshots and clips.
- **Platform / DevEx teams** that want a self-hosted browser-testing service with their own
  model provider, their own database and no SaaS data path.

It is **not** aimed at teams that need a deterministic CI regression gate on day one, a native
mobile test cloud, load testing, or a security assessment.

## 4. What a run produces

Every run is a **parent session** with a set of **child worker sessions**. The parent is what
the user sees in history; the children hold the raw evidence.

| Artifact | Where it lives | What it answers |
|---|---|---|
| Original brief | Parent session `prompt` | What was asked |
| Expanded brief | Parent `expandedPrompt` + event | What the agent understood after discovery |
| Worker plan | Parent `workers[]` | Who tested what, and with which cases |
| Case outcomes | Worker `testCases[]` | What was observed, blocked, or not applicable |
| Findings | Parent `bugs[]` | Agent-reported defects with severity, steps and expected/actual |
| Screenshots | `data/sessions/<id>/shot-*.jpg` | Visual evidence at action time |
| Recordings | `data/sessions/<id>/video-*.webm` | One recording per tab |
| Focused issue clips | `data/sessions/<id>/issue-*.webm` | Only the reproduction interval for a finding |
| Console/network logs | Child session payload | Browser-side diagnostics, capped per worker |
| Reports | `report.md` in parent and each child directory | Human-readable Markdown summary |
| Live frames | `data/frames/<id>.jpg` | A throttled view of the active worker browser |

Reports and findings are **agent-reported observations**. They require human review; the
product says so repeatedly in the UI and the report.

## 5. Product principles

These principles explain many implementation choices and are worth preserving:

### 5.1 Real browser, real account, real artifacts

Workers drive Chromium through Playwright. They do not call APIs behind the app’s back or
simulate a browser in text. Sign-up flows can use a disposable mail.tm inbox; file workflows can
upload a real fixture and read the actual downloaded output. The evidence is the browser’s
output, not the model’s description of it.

### 5.2 The plan is a hypothesis, not a result

Discovery sees one page load. It cannot prove that a checkout, admin panel or export feature
works. The planner therefore produces **unobserved** cases, and every case starts `pending`.
Workers must verify applicability and record concrete evidence.

### 5.3 Evidence gates, not confidence scores

QASCADE uses hard gates:

- A **failed case** needs at least one bug already reported in that worker session.
- A **bug** needs `begin_reproduction`, at least one successful browser action after it, and a
  report while the failure is visible.
- A **replay** needs a valid reproduction interval whose source videos still exist. There is no
  full-session fallback.

This is deliberately stricter than “the model said it failed.” It also means some real issues
may be recorded as `blocked` rather than `failed` when the agent cannot reproduce them
cleanly — which is the honest outcome.

### 5.4 Blocked is a first-class result

Missing fixture, login wall, captcha, payment wall, unavailable email verification, or a tool
that cannot inspect a file are **blockers**, not passes and not evidence that a feature is
absent. The UI exposes blocked cases separately and never folds them into “passed.”

### 5.5 Isolation by default

Each worker gets its own browser process, context, storage, recordings and (when needed) a
disposable account and inbox. Workers must not mutate a shared account, spend another worker’s
quota, or reset someone else’s credentials. If the user supplies one authorized account, only
the first worker may use it; the rest create their own or record an access blocker.

### 5.6 Self-hosted and provider-neutral

The model is any OpenAI-compatible endpoint with tool-call support. The queue is Postgres. The
artifacts are on a mounted volume. There is no proprietary agent framework, no Redis/BullMQ, no
S3 dependency and no WebSocket service. A small team can run the whole thing on one machine or
a pair of containers.

### 5.7 Honest limitations in the interface

The UI repeatedly states that findings are not independently verified, that discovery is
limited, that recordings are evidence rather than proof of reproducibility, and that legacy
runs without focused replay boundaries show no clip. This is a product decision: trust comes
from visible provenance, not from a clean dashboard.

## 6. Capability map

| Capability | Status | Notes |
|---|---|---|
| URL + natural-language brief | Implemented | Full URLs and bare domains; missing/ambiguous target prompts clarification |
| Multi-user auth | Implemented | Neon Auth email/password + Google |
| Per-user ownership | Implemented | Every session, finding, file, frame, replay and stop call |
| Discovery + brief expansion | Implemented | First target only; one snapshot + screenshot |
| Task-derived worker planning | Implemented | 1–8 workers, 1–16 cases each, strict schema |
| Independent Chromium per worker | Implemented | Separate process, context, viewport 1280×800 |
| Bounded concurrency | Implemented | Default 2 lanes, max 8 |
| Browser toolset | Implemented | navigate, click, type, press, select, scroll, back, wait, resize, upload, close tab |
| Disposable inbox | Implemented | mail.tm; create once, read newest 5 messages |
| Fixtures | Implemented | 5 × 10 MiB per run; DOCX/PDF/TXT/JSON/CSV/MD/HTML extraction |
| Download inspection | Implemented | `list_downloads` + `read_download`; notification alone is not proof |
| Case tracking | Implemented | Six statuses; failed requires a confirmed bug |
| Findings | Implemented | Severity, steps, expected/actual, source worker, screenshot |
| Duplicate consolidation | Implemented | Exact normalized title + URL + expected + actual |
| Per-tab recordings | Implemented | 25 fps WebM, finalized on browser close |
| Focused issue clips | Implemented | FFmpeg on first view; cross-tab concat; no full-session fallback |
| Live browser view | Implemented | Polled JPEG frames every 400 ms while running |
| Console/network logs | Implemented | Latest 2,000 per worker stored; latest 1,000 shown |
| Markdown reports | Implemented | Parent + per-worker `report.md` |
| Stop / cancel | Implemented | Job flag + in-memory abort; cleanup preserves recordings |
| Queue with heartbeat | Implemented | 5 s heartbeat, 2 min stale reap, single attempt |
| SSRF protection | Implemented | URL + DNS + per-request guard; private targets opt-in only |
| Quotas | Implemented | Runs/day, active runs, workers/run, turns/worker |
| Billing / plans | Not implemented | Private beta; quotas only |
| Editable regression suite | Implemented | Versioned assertions, reviewed enablement, manual/scheduled/CI execution, encrypted test accounts, fixtures and evidence-linked results |
| CI/CD integrations | Partial | Personal read-only GitHub OAuth PR analysis, Jira filing/retests, Slack run notifications and regression-suite CI triggers; no provider webhooks |
| SSO / RBAC / audit log | Not implemented | Single role: authenticated owner |
| Mobile/native app testing | Not implemented | Web targets only |
| OCR for scanned PDFs | Not implemented | Image-only PDFs are explicitly unsupported |

## 7. What QASCADE deliberately is not

Being clear about the boundary makes the product easier to trust:

- **Not a replacement for human QA judgment.** It produces observations and evidence for a
  human to review.
- **Not deterministic replay.** Regression suites re-execute reviewed assertions through AI
  browser workers; they do not replay recorded network traffic or guarantee pixel-identical
  output.
- **Not a security scanner.** It performs no penetration testing, fuzzing or exploit attempts.
- **Not a load tester.** Workers run small, bounded, authorized flows.
- **Not a guarantee of reproducibility.** A clip shows what happened in that run; it does not
  prove the defect reproduces every time.
- **Not a bug-count contest.** The planner is told there is no target number of cases or bugs,
  and workers must report each distinct defect once.

## 8. Example briefs

The composer ships with examples that show the intended style:

- “Explore the main user-facing flows. Check navigation, forms, and clear success or error
  feedback. Do not submit purchases or perform destructive actions.”
- “Test the sign-in form with valid and invalid input. Check field validation, error messages,
  and keyboard accessibility. Do not change account credentials.”
- “Inspect navigation and key pages at desktop and mobile widths. Report clipped content,
  inaccessible controls, or broken responsive behavior.”
- “Review the cart and checkout flow through the last step before placing an order. Do not
  submit an order or enter real personal or payment data.”

A good brief names the workflow, the outcome that matters, and the exclusions. A narrow brief
produces a focused run; a broad brief produces a team, more time and more evidence to review.

## 9. Private beta scope

The current build is intentionally a private beta:

- Sign-up is open by default; `SIGNUP_ALLOWLIST` can restrict email/password sign-ups.
- There is no billing, plan enforcement, org/team model, SSO, RBAC or audit log.
- The queue is single-attempt: a crashed worker marks the run failed rather than resuming it.
- One shared data volume is assumed; multi-host workers would need object storage.
- Live view is polled JPEG, not a video stream.
- Findings are agent-reported and require review.

Change Impact, Scenario Discovery and Regression Suite are shipped workflows. Defect
Prevention and Failure Investigation remain explicit placeholders. Do not present those two
planned screens as shipped.

## 10. How to judge a QASCADE run

A useful review order:

1. **Read the brief and expanded brief.** Did the agent understand the scope and exclusions?
2. **Read the worker plan.** Did it split the work sensibly, or duplicate coverage?
3. **Read the cases.** Which are `passed` with evidence, which are `failed` with a linked
   finding, which are `blocked` and why?
4. **Review each finding.** Is the expected/actual difference user-visible? Do the steps match
   the clip? Is the severity defensible?
5. **Watch the focused clip.** It starts at the first action after the reproduction marker, not
   at session start, and ends after the failure postroll.
6. **Check the report.** It restates coverage, errors, blockers and findings in Markdown.

The product is working as intended when a reviewer can answer those questions **without
trusting the model’s summary**.
