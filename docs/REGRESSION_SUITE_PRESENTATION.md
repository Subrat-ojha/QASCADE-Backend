---
marp: true
theme: default
paginate: true
title: "QASCADE Regression Suite"
description: "From one-off AI browser runs to repeatable, evidence-backed regression checks"
---

# QASCADE Regression Suite

### From one-off AI browser runs to repeatable, evidence-backed checks

December 2026

<!-- Speaker note: The message is not "AI replaces QA." It is "QA knowledge becomes a repeatable contract, and every execution produces evidence." -->

---

## The problem

A code change can break behavior nobody edited.

Teams then choose between two bad options:

- **Run everything:** slow, expensive, often skipped.
- **Run only the changed area:** fast, but misses indirect breakage.

Manual regression knowledge also disappears with the person or run that created it.

<!-- Speaker note: This is the setup. Do not jump straight to the feature. Establish the cost of not having a repeatable regression contract. -->

---

## What a regression suite is

A regression suite is a **saved contract**:

1. What setup is required
2. Which ordered actions to perform
3. What observable result must be true

The suite definition is stable.
The execution evidence is new every time.

> A suite is not a recording and not a report. It is a reusable assertion.

---

## Why QASCADE needs both layers

| One-off test run | Regression Suite |
|---|---|
| Explores and discovers | Repeats a reviewed contract |
| Cases are hypotheses until observed | Cases are explicitly enabled definitions |
| Evidence belongs to one run | Every execution creates new evidence |
| Prompt may produce a different plan | Stable IDs and definitions are frozen |
| Good for finding new bugs | Good for proving important behavior still works |

QASCADE keeps the exploratory workflow and adds a separate regression workflow.

---

## The QASCADE model

```text
Suite definition
  ├── stable RS-… case IDs
  ├── preconditions, ordered steps, expected result
  ├── revision number
  ├── optional fixtures
  └── optional encrypted test account
          │
          ▼
Execution snapshot
  ├── exact suite revision
  ├── exact selected cases
  ├── exact fixture versions
  └── exact target URL
          │
          ▼
Browser workers → observations → evidence → pass / fail / blocked / incomplete
```

<!-- Speaker note: Definition and evidence are deliberately separate. Editing a suite creates a new revision; old executions keep their original snapshot. -->

---

## User journey: 7 steps

1. **Create a suite** with name and optional default deployment URL.
2. **Author assertions** manually, import recorded cases, or promote Scenario Discovery candidates.
3. **Review and enable** only trusted checks.
4. **Run** all enabled checks or a selected subset against a deployment.
5. **Watch** browser workers execute the frozen assertions.
6. **Review** per-case results, notes and evidence.
7. **Schedule or trigger from CI**, or retry only failed/blocked cases.

---

## Authoring: three safe entry points

### Manual
Write preconditions, ordered actions and an expected outcome.

### Import a recorded run
The recorded observation becomes a **disabled draft** with provenance.
It is not automatically trusted as today's expected result.

### Promote from Scenario Discovery
A reviewed candidate becomes a **disabled draft** in the suite.
Its discovery provenance is retained.

In every path, a human must review and enable the check before it can run.

---

## Running a suite

The run dialog fixes:

- Deployment URL
- Selected enabled cases
- One-run account override, if needed

The execution freezes:

- Suite revision and case definitions
- Fixture content versions
- Target URL
- Stable case IDs

No replanning, adding or weakening assertions during that execution.

---

## Result semantics: no false greens

Per case:

- Any failed observation → **failed**
- Otherwise any blocked → **blocked**
- Pending/running → **pending/running**
- All observations passed → **passed**
- No recorded result → **not_recorded / inconclusive**

Full-suite verdict:

- Any failure → **failed**
- Any block → **blocked**
- Missing/unverified/stopped result → **incomplete**
- Only every selected case passing → **passed**

> A subset pass is not a full-suite pass.

---

## Scheduling and CI

**Schedule**

- 1 hour to 7 days
- Queue mode and a running worker required
- Missed intervals do not create a catch-up burst
- One active execution per suite

**CI**

- Suite-scoped Bearer token
- Hash-only storage; shown once
- Idempotent `requestKey`
- Poll by `executionId`
- Gate only on `execution.result.status === "passed"`

<!-- Speaker note: CI can run saved assertions but cannot read suite passwords, edit the suite, or change its fixtures. -->

---

## Security and ownership

- Every suite and execution belongs to the authenticated owner.
- Another user cannot read or run it.
- Test-account passwords are encrypted and not sent to the model.
- Fixtures are copied into the execution snapshot.
- CI tokens are hash-only and suite-scoped.
- Mutation routes reject foreign/cross-site origins.
- Docker port mapping is handled by trusting both the internal request origin and configured `APP_URL`.

---

## Architecture

```text
Regression Suite UI
  app/qascade/RegressionSuites.tsx
  SuiteEditor / SuiteImport / SuiteExecution / SuiteAutomation
          │
          ▼
API routes
  /api/regression-suites
  /api/regression-suites/[id]
  /api/regression-suites/[id]/runs
  /api/regression-suites/[id]/schedule
  /api/regression-suites/[id]/ci-token
  /api/regression-suites/[id]/trigger
          │
          ▼
suite-service / suite-model / suite-automation / suite-secrets
          │
          ▼
qa_regression_suites + qa_regression_suite_runs
          │
          ▼
run-start → queue → worker → Playwright browser
          │
          ▼
case observations → suite result + evidence links
```

---

## Live demo suite

![Regression Suite live execution](assets/regression-suite-live.png)

**ResumeXpert — Core Regression**

- 4 enabled reviewed assertions
- Revision 1
- Target: `https://resumexpert.ai/`

---

## Live result

Execution: 4 checks

- **3 passed**
- **1 failed**
- **0 blocked**
- **0 unverified**

The failure is the known footer-link defect:

> Footer Company and Legal links navigate to real pages

QASCADE did **not** turn the suite green. It linked the failed case to evidence and created a finding.

<!-- Speaker note: The failed suite is the point. A regression suite that always passes is not evidence. This run proves the negative path works too. -->

---

## What makes the result trustworthy

- Stable case IDs
- Frozen definitions and revision
- Per-case notes and evidence links
- Explicit blocked/unverified states
- No automatic assertion healing
- No inference that a missing result passed
- Human review remains required

---

## Honest limitations

- Not deterministic replay; the browser is re-executed.
- Not recorded network replay.
- Not instrumented code coverage.
- Visual regression highlights changed pixels separately from functional verdicts.
- Not automatic assertion healing.
- Not a full API/mobile/native test platform.
- Model/browser variability can still produce flaky or blocked results.
- No team-owned suites or RBAC yet; suites are personal to the authenticated owner.

---

## Suggested 10-minute demo

1. Open **Regression Suite**.
2. Show the suite list and the **ResumeXpert — Core Regression** suite.
3. Open **Assertions** and read one definition aloud.
4. Open **Executions** and show the frozen revision and target.
5. Show the result badges: **3 passed, 1 failed, 0 blocked**.
6. Open the failed footer case and follow its evidence link.
7. Open **Schedule & CI** and explain the available controls without saving.
8. Close with the limitation slide and the “suite ≠ green dashboard” message.

---

## Closing

A regression suite turns reviewed QA knowledge into a contract.

QASCADE adds:

- repeatable authored checks
- browser execution with evidence
- conservative result semantics
- manual, scheduled and CI entry points
- owner-scoped security

### The goal is not more green checks.

### The goal is trustworthy evidence that the important behavior still works.

---

# Appendix

## Data model

| Table | Purpose |
|---|---|
| `qa_regression_suites` | Versioned suite definitions, owner, archive state |
| `qa_regression_suite_runs` | Immutable execution snapshots and status |
| `qa_suite_schedules` | Interval, next run, last attempt/error |
| `qa_suite_ci_tokens` | Hash-only suite-scoped CI credentials |
| `qa_suite_credentials` | Encrypted saved suite test account |
| `qa_scenario_discoveries` | Optional source for promoted draft cases |

## Main code

- `app/qascade/RegressionSuites.tsx`
- `app/qascade/SuiteEditor.tsx`
- `app/qascade/SuiteExecution.tsx`
- `app/qascade/SuiteAutomation.tsx`
- `app/qascade/SuiteImport.tsx`
- `lib/suite-service.ts`
- `lib/suite-model.ts`
- `lib/suite-automation.ts`
- `lib/suite-secrets.ts`
- `lib/request-origin.ts`

## Verification snapshot

As of December 10, 2026:

- 159 unit/integration tests pass
- TypeScript passes
- Production Next.js build passes
- Live Docker suite creation and execution verified
- Live run: 3 passed, 1 failed, 0 blocked, 0 unverified

## Companion Q&A

- [`QASCADE_PRESENTATION_QA.md`](QASCADE_PRESENTATION_QA.md) — broad Q&A for the complete application
- [`REGRESSION_SUITE_QA.md`](REGRESSION_SUITE_QA.md) — deep Regression Suite appendix
