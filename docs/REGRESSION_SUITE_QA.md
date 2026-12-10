# Regression Suite — Presentation Q&A

This is a companion to [`REGRESSION_SUITE_PRESENTATION.md`](REGRESSION_SUITE_PRESENTATION.md). Answers are written to be useful in a live presentation: short enough to say aloud, with the important caveat included.

## The 30-second answer

> QASCADE Regression Suite stores reviewed browser assertions separately from execution results. Each run freezes the suite revision, selected cases, fixtures and target URL, executes them through the normal browser workers, and returns conservative pass/fail/blocked/incomplete evidence. It supports manual runs, intervals and suite-scoped CI triggers.

## The one-sentence distinction

> **Change Impact decides what to retest for a code change; a Regression Suite defines the checks that must keep working.**

---

# Product and value

### 1. What is a regression suite in QASCADE?

A versioned set of reviewed browser checks. Each check has preconditions, ordered steps and an expected user-visible outcome. The same definitions can be run repeatedly against a deployment.

### 2. What problem does it solve?

It prevents important QA knowledge from disappearing after a one-off run. Teams get repeatable checks, comparable evidence and a way to run them manually, on a schedule or from CI.

### 3. Why not just run the same prompt again?

A prompt produces a new plan. A suite preserves exact case IDs, steps, expected outcomes and a revision. Replanning would make results harder to compare and could silently weaken coverage.

### 4. Is a completed run the same as a passing suite?

No. A run can complete while containing failed, blocked or unverified cases. A suite passes only when every selected case passed and the execution is complete.

### 5. Who is it for?

QA engineers, developers, product teams and release owners who have identified important flows and want to keep verifying them after changes.

### 6. What is the business value?

Less repeated manual work, fewer forgotten checks, comparable evidence across releases and a CI gate that is explicit about what was and was not verified.

### 7. Does it guarantee the application has no regressions?

No. It verifies only the selected assertions against the selected environment. Untested behavior, missing evidence and environment differences remain risks.

### 8. What should a first suite contain?

A small set of high-value checks: sign-in, core creation flow, payment-free checkout boundary, export/download, account isolation, and known critical regressions.

### 9. How many checks should a suite have?

Start with 3–10 trusted checks. The technical limit is 40 per suite. Large suites increase runtime, cost and the chance of external-state interference.

### 10. Is it only for public websites?

It is designed for HTTP/HTTPS web applications. Authenticated flows are supported with a dedicated test account. Native mobile apps and desktop applications are not.

### 11. Does it replace manual QA?

No. It replaces repetitive re-checking of known behavior. Humans still decide whether expected behavior is correct, review evidence and investigate failures.

### 12. What is the key demo message?

A failed suite is not a failed product demo. It proves QASCADE is reporting evidence rather than forcing a green dashboard.

---

# Authoring and suite lifecycle

### 13. How do I create a suite?

Open **Regression Suite → New suite**, enter a name and optionally a default deployment URL.

### 14. How do I add assertions?

Three ways:

- Write them manually.
- Import tracked cases from a previous QASCADE run.
- Promote reviewed Scenario Discovery candidates.

### 15. Are imported cases automatically trusted?

No. They arrive disabled with provenance. A human must review the steps and expected result and explicitly enable them.

### 16. Why are imported cases disabled?

A historical observation is not proof that the same behavior is intended today. Trusting it automatically would turn a past bug into a false expected result.

### 17. What is the difference between a draft and an enabled case?

A draft is excluded from execution. An enabled, reviewed case must have at least one action step and a nonempty expected result and can be selected for a run.

### 18. Can I edit a suite after running it?

Yes. Every save creates a new revision. Existing executions keep their original snapshot and are not rewritten.

### 19. What happens if two people edit the same revision?

The stale save returns `409 Conflict`. The editor must reload rather than overwrite a newer revision.

### 20. Can I delete an individual case?

Yes, from the next revision. The editor removes it from the definition; historical executions retain their frozen copy.

### 21. Can I archive a suite?

Yes. Archiving stops future schedules and revokes CI access while retaining execution history and evidence.

### 22. Can I unarchive a suite?

The current UI treats archiving as an automation-ending action. Create a new suite if you need to resume work.

### 23. What is the maximum suite size?

40 cases. A case can have up to 100 ordered action steps, 30 tags, a 500-character title and a 10,000-character expected result.

### 24. Can I save a test account with the suite?

Yes. It is encrypted and reused by future executions. A one-run override is also supported without changing the saved account.

### 25. Can I save fixtures?

Yes: up to five files, each no larger than 10 MiB. Fixture content is snapshotted for each execution.

### 26. Can I export the suite to Playwright, Cypress or JUnit?

Not currently. Suite assertions are natural-language browser contracts executed by QASCADE workers; there is no code export or framework conversion.

---

# Execution and results

### 27. How does a run start?

`POST /api/regression-suites/<id>/runs` validates the request, freezes a snapshot, reserves an execution, and starts a normal queued browser run through `run-start`.

### 28. What exactly is frozen?

The suite revision, selected case definitions, target URL, fixture versions, suite identity and selected account. The first failure remains attached to that execution.

### 29. Does the model replan the suite?

No. The execution plan contains the frozen case IDs and titles. The model cannot add, remove or weaken a suite assertion.

### 30. Does the browser agent still use AI?

Yes. The agent decides how to perform the browser actions and record evidence, but it works inside the fixed assertion contract.

### 31. Why is there still variability?

A browser is a live environment. Page layout, network state, external services, account state and model behavior can vary. The contract is stable; the execution is not a deterministic recording.

### 32. What does `passed` mean for one case?

All observations for that stable case ID were recorded as passed, with evidence, in the execution.

### 33. What does `failed` mean?

At least one observation for the case failed and the worker linked the required finding/evidence. A suite with any failed case is failed.

### 34. What does `blocked` mean?

The worker could not complete the check because of a concrete blocker, such as missing access, unavailable fixture or an environment problem. It is not a pass.

### 35. What does `incomplete` mean?

The suite result cannot be trusted as a complete pass: for example, the execution is still starting, the session stopped, some cases were not recorded, or results are unverified.

### 36. Why did a suite fail when three of four checks passed?

Suite-level status is conservative: any failed case makes the whole suite failed. The execution view still shows the exact counts: 3 passed, 1 failed.

### 37. Why did the old UI say “4 checks failed”?

That was an ambiguous execution-list label. It was corrected to show `4 checks · failed`; the execution detail separately shows `3 passed`, `1 failed`, `0 blocked`, `0 unverified`.

### 38. Can I run only selected cases?

Yes. A partial execution is explicitly labelled. A subset pass is not a full-suite verdict.

### 39. Can I retry only failed or blocked cases?

Yes. A retry uses the original snapshot and the original target. The first failure remains retained as a separate execution.

### 40. Can two executions of the same suite overlap?

No. QASCADE prevents overlapping active executions for one suite to avoid saved-account and environment conflicts.

### 41. What happens if startup fails?

The execution is recorded as an error with a visible message. It is not turned into a pass or a green suite.

### 42. Where is the evidence?

Each case links to its browser session and finding evidence. The suite result is an index over stable case IDs, not a replacement for the underlying run.

### 43. Can I stop a suite execution?

Open its linked browser run and stop it. Unfinished cases remain non-passes.

---

# Scheduling and CI

### 44. Can a suite run automatically?

Yes. Use **Schedule & CI** to set an interval between 1 hour and 7 days, or trigger it from CI with a suite token.

### 45. What is required for scheduling?

`RUNNER_MODE=queue`, a running queue worker, an active target URL and at least one enabled assertion.

### 46. What happens when a slot is missed?

QASCADE advances to the next future slot in the original cadence. It does not create a catch-up burst of runs.

### 47. How does CI authenticate?

Create a suite-scoped CI token in the UI, copy it once, and send it as `Authorization: Bearer …` to the trigger endpoint.

### 48. What is the CI trigger body?

At minimum a stable `requestKey`, optionally selected `caseIds` and a `targetUrl`. The same request key returns the same execution.

### 49. How does CI poll a run?

`GET /api/regression-suites/<suiteId>/trigger?executionId=<id>` with the same Bearer token.

### 50. What result should CI gate on?

Only `execution.result.status === "passed"` for the intended full-suite scope. Do not treat a subset pass as a full-suite pass.

### 51. Can CI read or change the saved password?

No. CI can use saved credentials and fixtures but cannot read passwords or edit the suite definition.

### 52. How are CI tokens stored?

Only a SHA-256 hash is stored. The raw token is shown once at creation and can be revoked.

### 53. Can CI choose a different target URL?

The trigger contract permits a target URL if the request is authorized, but this changes the execution's environment. It cannot use fixtures or mutate saved credentials.

### 54. Does archiving a suite stop its schedule and CI?

Yes. It removes the schedule and CI token while preserving historical executions.

---

# Security and privacy

### 55. Are suites isolated between users?

Yes. Suites and executions are owner-scoped in the application layer. There is no team or organization sharing yet.

### 56. Is this database-enforced row-level security?

No. Ownership is enforced by authenticated API routes and owner-filtered queries. Do not describe it as Postgres RLS.

### 57. How are suite passwords stored?

They are encrypted with suite and owner-bound authenticated encryption and are not exposed in API responses.

### 58. Does the model see the password?

The password is not sent to the model; the browser tool substitutes the secret at the point of use and redacts it from evidence.

### 59. Are artifacts private?

Artifacts are served through authenticated, owner-checked routes with filename and extension whitelisting.

### 60. What fixed the Docker `403 Cross-origin requests are not allowed` issue?

The mutation origin check now trusts both the request URL origin and the configured public `APP_URL`. This handles a browser using `localhost:3211` while the container sees `localhost:3000`, while still rejecting foreign origins and `sec-fetch-site: cross-site`.

### 61. Does this weaken CSRF protection?

No. The allowed public origin is deployment configuration, not an arbitrary client value. Foreign origins and explicit cross-site requests are rejected.

### 62. Can another user access my evidence link?

Evidence routes remain authenticated and owner-checked. A copied localhost link is not a public share link.

### 63. What data goes to the LLM provider?

Browser content and assertion context needed to execute the run. Suite passwords and CI tokens are not included.

### 64. What about PII in screenshots or page content?

Treat the target environment as sensitive. Use staging/test accounts, avoid real customer data, and follow your provider’s data-processing policy.

### 65. Is there an audit log?

Not currently. Execution history is visible, but there is no organization-wide audit export or RBAC log.

### 66. What happens if `APP_URL` is wrong?

OAuth callbacks and same-origin mutation checks can fail. Set `APP_URL` to the browser-facing application origin and keep it consistent across web and worker.

---

# Architecture and operations

### 67. Which modules implement the suite?

- `app/qascade/RegressionSuites.tsx` — list and workspace
- `SuiteEditor.tsx` — definitions
- `SuiteImport.tsx` — recorded-case import
- `SuiteExecution.tsx` — execution detail
- `SuiteAutomation.tsx` — schedule and CI
- `lib/suite-service.ts` — persistence and orchestration
- `lib/suite-model.ts` — normalization, result semantics, prompts
- `lib/suite-automation.ts` — scheduler and CI
- `lib/suite-secrets.ts` — encrypted accounts

### 68. Which database tables are used?

`qa_regression_suites`, `qa_regression_suite_runs`, `qa_suite_schedules`, `qa_suite_ci_tokens` and `qa_suite_credentials`.

### 69. Why store the whole suite as JSONB?

The definition evolves quickly and contains nested cases, steps and tags. Revisioning the payload keeps one atomic contract and makes historical snapshots straightforward. The trade-off is that reporting across arbitrary nested fields needs projections or indexes.

### 70. How does a suite run relate to a normal QASCADE run?

The suite starts a normal top-level run with `suiteRun` metadata and an `executionPlan` of kind `regression-suite`. Workers execute cases with their stable IDs and record evidence in the normal session.

### 71. How many workers can a suite use?

The normal approved-plan limits apply: up to eight workers, with bounded case grouping. A supplied account forces a single owning worker because shared-account mutations are unsafe in parallel.

### 72. Do cases in one worker share a browser?

Yes. Cases share that worker’s browser and must provide their own setup. There is no deterministic stage orchestration between cases.

### 73. Does a suite execute repository code?

No. It executes the deployed web application in a browser. QASCADE does not build, deploy or run repository code as part of a suite.

### 74. What happens if the queue worker is down?

Manual execution cannot start; scheduled slots become visible errors rather than silent passes. Keep the worker process running.

### 75. How do I observe suite startup failures?

Inspect **Executions**, the linked browser run, and worker logs. Execution status and error fields are intentionally non-green.

### 76. Can I run suites in inline mode?

Manual execution can use inline mode, but scheduling requires queue mode. The scheduler is part of the worker lifecycle.

### 77. Can I scale workers horizontally?

The design supports multiple worker replicas because jobs are claimed with `FOR UPDATE SKIP LOCKED`. Shared artifact storage still requires a shared volume or future object storage.

### 78. What is the most likely source of flakiness?

External page changes, unstable test data, shared accounts, unavailable fixtures, network failures and non-deterministic page state. Suite definitions alone cannot eliminate these.

### 79. Does the suite verify screenshots pixel-by-pixel?

No. It verifies browser-observed outcomes and evidence. Screenshot comparison is not a suite verdict.

---

# Comparisons

### 80. How is this different from Playwright or Cypress?

Those are code-based test frameworks with deterministic browser control. QASCADE suites are natural-language browser contracts executed by AI workers. They are broader and easier to author, but less deterministic and not a replacement for a code-level test suite.

### 81. How is this different from TestRail or a test-management tool?

TestRail stores test definitions and results. QASCADE also executes the checks in isolated browsers and records evidence. It is an execution product, not only a case repository.

### 82. How is this different from low-code regression tools?

Low-code tools usually record and replay selectors and flows. QASCADE preserves a reviewable assertion contract and uses an agent to operate the live page, with explicit blockers and evidence rather than silent healing.

### 83. How is it different from Change Impact?

A Regression Suite is the durable set of checks that must continue to work. Change Impact is a PR-specific analysis that selects likely affected checks from code and historical evidence. They solve adjacent but different problems.

### 84. Can Change Impact automatically run my regression suite?

Not as a direct one-click integration today. Change Impact builds an approved execution plan from PR context and historical cases; suite support is a separate workflow. Treat them as complementary tools, not one automatic pipeline.

### 85. Could I use Jira issues as regression cases?

You can manually create suite assertions that describe Jira behavior, and reference issue IDs in steps/tags. Direct Jira sync into suite definitions is not implemented.

### 86. Does this replace exploratory testing?

No. Exploratory testing finds new risks. Regression suites protect known important behavior.

### 87. Does this replace unit tests or API tests?

No. Browser regressions are one layer. Unit and API tests remain faster and more precise for logic.

### 88. What is the strongest honest claim?

QASCADE turns reviewed browser knowledge into a repeatable, evidence-backed contract with conservative failure semantics and multiple launch paths.

---

# Limitations and roadmap

### 89. What is not implemented today?

- deterministic replay
- network recording/replay
- instrumented code coverage
- pixel/perceptual diff
- automatic assertion healing
- code export to Playwright/JUnit
- native mobile or desktop app testing
- team-owned suites and RBAC

### 90. Is a suite a “test case” in the traditional sense?

It is a container of reviewed assertions. Each case has preconditions, steps and an expected outcome, but execution is agent-driven rather than a fixed selector script.

### 91. Can the agent heal a broken assertion?

No. If a definition is wrong or the product changed intentionally, a human edits it and creates a new revision.

### 92. Can a failed test be ignored or quarantined automatically?

Not automatically. You can disable or edit cases and create a new revision; history remains visible. There is no automatic quarantine.

### 93. What is the future team model?

Likely workspace-owned suites, explicit roles, shared scheduling and audit history. That requires a data-model and permission change; do not claim it today.

### 94. What would improve trust next?

Better evidence summaries, baseline/flake analytics, deterministic replay for selected flows, team permissions, signed CI results and richer execution telemetry.

### 95. Can I use it for a production smoke test?

Only with a dedicated authorized test account and non-destructive checks. Never point it at real customer data, payments or destructive actions without explicit permission.

### 96. Is there a “run all suites” dashboard?

Not currently. Each suite has its own execution history; there is no global release gate across suites.

### 97. Does it alert on failures?

Not directly. Results are visible in QASCADE; CI can poll the trigger endpoint and fail its own build. Slack/Jira notifications are separate workflows.

### 98. What does “perfect” mean here?

End-to-end behavior is working, but no browser test product can guarantee every regression. “Perfect” should mean: definitions are frozen, evidence is preserved, results are honest and failures are actionable.

---

# Demo and troubleshooting

### 99. Where do I click in the demo?

`/regression-suites` → select **ResumeXpert — Core Regression** → **Executions** → open the latest execution.

### 100. What should I point out first?

The suite is revision 1, has four enabled assertions, and the execution is frozen to a target URL and stable case IDs.

### 101. What result should I show?

Three passed, one failed, zero blocked and zero unverified. Open the failed footer case and follow its evidence/finding link.

### 102. Why is a failing demo good?

It shows QASCADE does not infer a pass from a completed run. The failure is a known, reproducible product defect rather than a fabricated green result.

### 103. Why does the execution list say failed when three checks passed?

The suite-level status is conservative. Any failed case makes the suite failed. The detail view still exposes exact counts.

### 104. I got a 403 when saving/running in Docker. What should I check?

Ensure `APP_URL` matches the browser-facing origin, rebuild the latest image, and consult the same-origin helper tests. The current code supports the published port separately from the internal container port.

### 105. My schedule is not running. What should I check?

Confirm `RUNNER_MODE=queue`, the worker is running, the suite has a target and enabled assertions, and the schedule time is in the future.

### 106. My CI call returns 401/403. What should I check?

The token must be current, enabled and suite-scoped. Archived suites and rotated/revoked tokens are rejected. Send the token as a Bearer credential, not a user session.

### 107. A case is blocked rather than failed. What does that mean?

The worker could not complete the assertion due to a real blocker. A blocker is a non-pass and remains visible; do not describe it as a product defect without evidence.

### 108. Where do I find the exact source of a result?

Open the case evidence link, then the worker session, and inspect case notes, screenshots, console/network logs and linked findings.
