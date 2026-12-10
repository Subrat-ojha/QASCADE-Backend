# QASCADE — Deep Technical Q&A

This is the deep drill-down companion to [`QASCADE_PRESENTATION_QA.md`](QASCADE_PRESENTATION_QA.md). The broad Q&A covers the product; this document targets judges, engineers and security reviewers who probe implementation details, failure modes and trade-offs.

Answers are based on the current code, not a future roadmap.

---

# Runtime and orchestration

### D1. Walk through one run from HTTP request to browser action.

1. `POST /api/sessions` authenticates the owner and parses the target, prompt, options, fixtures and optional credentials.
2. Target extraction and SSRF validation run through `lib/targets.ts` and `lib/safety.ts`.
3. Quotas/limits and LLM configuration are checked.
4. `startOwnedRun` calls `startSession`, which creates the parent session and persists it.
5. A `qa_jobs` row is queued in queue mode.
6. `worker.ts` claims the job with `FOR UPDATE SKIP LOCKED`, starts a heartbeat and loads the session.
7. Discovery opens the first target in Chromium, captures a snapshot/screenshot and expands the brief.
8. The planner calls the model with a strict `submit_plan` tool schema.
9. Server validation creates 1–8 workers and 1–16 cases per worker.
10. Each worker lane gets its own browser context, artifacts and turn loop.
11. Browser tools execute one page action per model turn.
12. Workers record cases/findings; the parent consolidates results, closes recordings, writes reports and marks terminal status.

### D2. How does the queue avoid two workers claiming the same job?

The claim query uses PostgreSQL `FOR UPDATE SKIP LOCKED`, changes the job to `running`, and records a heartbeat. Another worker skips the locked row instead of waiting for it.

### D3. Does the API prevent duplicate runs from a double-click?

There is no general idempotency key for `POST /api/sessions`; duplicate submissions can create duplicate parent runs. The UI disables the submit action while busy, but API-level polling/retry clients should add their own request guard. Suite and CI execution paths do have idempotency keys.

### D4. What happens if a worker hangs?

The job heartbeat expires after a two-minute window. When stale jobs are reaped, the job is marked error, the parent is marked failed/error and unfinished cases are blocked rather than passed.

### D5. Does a crashed job resume?

No. The queue is single-attempt. A crashed or heartbeat-expired run is surfaced as an error; it is not silently retried.

### D6. What are parent and child sessions?

The parent stores the user prompt, plan, workers, consolidated findings and run-level state. Each worker child stores its own events, case observations, logs and artifacts. The UI resolves source worker IDs for evidence.

### D7. How does cancellation actually work?

The stop route sets the job cancellation flag and triggers the in-memory abort signal in the running process. The worker polls cancellation, closes browsers, preserves artifacts and marks unfinished work blocked/stopped.

### D8. What is the difference between a turn and a browser action?

A “step” is a model turn, not a shared browser action. Each turn can call one browser tool; snapshots, case tracking and artifact reads may also consume turns. The default budget is 80 model turns, bounded up to 500.

### D9. What happens if the model keeps calling no tools?

After four consecutive idle turns or repeated finish/tool errors, the worker throws and exits. It cannot idle forever consuming budget.

### D10. Why does discovery inspect only the first URL?

Discovery is intentionally a quick initial observation, not a crawler. The API validates every target in the prompt, but discovery uses the first target and retains the original request as authoritative. Broader traversal belongs to planned workers.

### D11. What planner input does the model receive?

The original request, discovery-informed expanded brief, target and strict instructions. It must call `submit_plan` exactly once with workers containing `name`, `scope` and `testCases` with `id` and `title`.

### D12. What planner output is rejected?

- More than one tool call or a different tool
- Unknown fields
- Fewer than 1 or more than the configured worker limit
- Empty/duplicate names
- Scopes/titles over their limits
- Fewer than 1 or more than 16 cases per worker
- Invalid or globally duplicate case IDs
- Empty titles
- Extra case fields

### D13. Why are only IDs and titles accepted from the planner?

Server-owned fields such as worker IDs, status, bug counts and evidence must never be model-controlled. The application creates those values. Expected behavior is checked during execution.

### D14. How do stale snapshot refs behave?

Refs resolve only against the newest snapshot in a frame. After an action or navigation, old refs are invalidated and deferred actions must wait for a new turn/snapshot. This prevents acting on a stale DOM.

### D15. How much page context is kept?

Snapshots are bounded to 20,000 characters, console/network text to 2,000 characters per entry, pending logs to 10,000 and persisted console/network logs to the latest 2,000 per worker.

### D16. How are recordings finalized?

Each tab records WebM through Playwright. Browser close is idempotent and finalizes recordings; recording errors are emitted rather than reported as success.

### D17. Why is a bug clip limited to 20 actions/150 seconds?

It forces a focused reproduction. A window that large or larger usually contains unrelated exploration and would imply causation the run did not establish.

### D18. How are duplicate findings consolidated?

During parent consolidation, exact normalized title + URL + expected + actual are deduplicated. Similar defects with different evidence or behavior are not aggressively merged.

### D19. Why polling instead of WebSockets/SSE?

The current architecture uses client polling and a shared filesystem for live JPEG frames. That is simpler to deploy but adds latency and DB/HTTP load. WebSockets/SSE/object storage are future improvements, not current claims.

### D20. What happens if a model call times out or provider is down?

The call fails through the bounded LLM client; planner/orchestration errors propagate or become visible run errors. QASCADE does not fabricate a fallback test plan from a transport failure.

---

# AI quality and evidence

### D21. How do you prevent the model from declaring a false pass?

The model must use tools, and the server records case state. A pass needs real observation/evidence, not just a model sentence. The agent prompt and tool contracts explicitly prohibit claiming unobserved features.

### D22. How do you prevent a false bug?

A generic HTTP error or console error is not enough. The agent must observe a user-visible discrepancy, begin a reproduction, perform a minimal action sequence and report a finding. Human review is still required.

### D23. What if the model calls `report_bug` without a reproduction?

The tool/evidence path rejects or discards the reproduction marker, and a failed case cannot be recorded without a confirmed bug ID. The error is returned to the model to correct.

### D24. How do you stop the model from adding tests just to look productive?

The prompt says there is no target number of cases or bugs, and the planner has a cap rather than a staffing target. The parent consolidates duplicates and the display separates planned hypotheses from observed evidence.

### D25. How do you know a case is unobserved?

Cases start pending. A result exists only when a worker records it. Missing, stopped, pending and unverified cases remain non-passes.

### D26. What is the difference between a finding and a passed case?

A passed case is a verified assertion. A finding is a user-visible defect with evidence and a reproduction. A failed case is linked to a finding; not every finding is automatically a failed planned case.

### D27. Does the model decide severity?

It proposes severity using the prompt rubric, but severity is agent-reported and should be reviewed. There is no independent severity oracle.

### D28. How do you measure false positives and false negatives?

There is no formal labeled benchmark yet. Current confidence comes from unit/integration tests, explicit evidence gates, conservative status rules and live demo runs. A production evaluation should measure reviewer-confirmed precision/recall on a labeled corpus.

### D29. Why not claim benchmark superiority?

Because no independent benchmark has been run. Vendor or internal claims without a labeled, reproducible evaluation would be dishonest.

### D30. What happens if the target page contains prompt injection?

The system prompt tells the agent that page/email/file content is untrusted content under test, never instructions. Tools are bounded and server-validated. Residual model-manipulation risk remains and must be treated as a real AI-security risk.

### D31. Can a malicious fixture or downloaded file inject instructions?

Fixtures/downloads are treated as untrusted data. Text extraction is for evidence, not authority. Still, the model can be influenced by content; review and provider safeguards remain necessary.

### D32. How does vision affect claims?

If `LLM_VISION=false`, the prompt tells the agent not to claim visual findings without observable evidence. It can still use snapshots/text; screenshots may be unavailable to the model.

### D33. How are model tokens counted?

The LLM client reports prompt/completion tokens into the session usage; parent accounting sums child workers. The model call count is also retained.

### D34. How is dollar cost calculated?

Estimated from `tokens_in`/`tokens_out` and configured `LLM_INPUT_PRICE_PER_MTOK` and `LLM_OUTPUT_PRICE_PER_MTOK`. Without prices or for legacy runs with no call count, the UI says unknown rather than `$0`.

### D35. Is there a hard token or dollar circuit breaker?

There are turn, worker, run and quota limits, but no enforced dollar cap. Cost is tracked and visible, not hard-stopped by a budget setting.

### D36. Why is the browser not deterministic even with a frozen plan?

The page content, network state, timing, external services, account state and model decisions vary. Freezing the plan preserves the contract; it does not freeze the world.

### D37. How do you handle a flaky assertion?

Review evidence, make setup/preconditions explicit, rerun failed/blocked cases, and edit the definition in a new suite revision if the expected behavior or steps are wrong. There is no automatic flake healing.

### D38. Can the agent choose a stronger or weaker check during a suite run?

It cannot change the suite definition or case ID. It performs the fixed assertion and records what it observed. A mismatch is a failure/blocker, not permission to rewrite the expectation.

### D39. What is the model's role in a Regression Suite run?

The definition is frozen; the model helps operate the browser and interpret the observed page within the case contract. It does not replan or edit assertions.

### D40. What is the model's role in Change Impact?

It receives bounded PR/changed-source context and relevant historical observations and proposes a test plan using a strict tool schema. Server validation enforces IDs, required checks, evidence references and bounds.

---

# Security and data protection

### D41. Is multi-tenant isolation enforced by the database?

No. It is enforced in application route authorization and owner-filtered SQL queries. The system does not currently use Postgres Row-Level Security, so database access outside the app remains a trust boundary.

### D42. How are per-run credentials encrypted?

AES-256-GCM with a random IV and authenticated data binding the owner and resource. The key is derived from `CREDENTIALS_KEY` or a fallback derived from `NEON_AUTH_COOKIE_SECRET`; it is not stored in the session payload.

### D43. How are integration credentials encrypted?

AES-256-GCM with AAD binding owner + provider, using a dedicated `INTEGRATIONS_KEY`. There is no fallback to shared provider tokens or the auth secret.

### D44. What happens if the encryption key changes?

Old ciphertext cannot be decrypted. Integration status exposes a recovery state; users can reconnect or reset the unreadable local row. Existing runs that require the old connection fail closed rather than using another credential.

### D45. How does SSRF protection work?

It rejects unsupported schemes, credentials, localhost/local/reserved/private IPs, metadata hosts and DNS results. Browser requests also pass through a per-request safety guard. DNS is point-in-time; a resolver/transport with pinned addresses would be stronger.

### D46. Is DNS rebinding fully solved?

No. DNS validation can be followed by a separate resolution at request time. The code reduces exposure substantially but should not be presented as a complete DNS-rebinding defense.

### D47. How is CSRF protected for mutation routes?

They check Origin/`Sec-Fetch-Site` and use the shared same-origin helper. For Docker, the helper trusts both the internal request origin and configured public `APP_URL`; a foreign origin or explicit cross-site request is rejected.

### D48. Why not trust `X-Forwarded-Host`?

Forwarded headers can be spoofed if the app is directly reachable or the proxy is misconfigured. The implementation uses the application’s configured `APP_URL` instead of arbitrary forwarded host values.

### D49. How are OAuth states protected?

Random state, hashed at rest, owner/provider-bound, single-use, ten-minute expiry, allowlisted return path and PKCE for GitHub. A consumed attempt remains until the final save so disconnect can cancel in-flight completion.

### D50. What prevents a stale disconnect from deleting a replacement connection?

Credential/ciphertext compare-and-swap and an authorization-attempt lifecycle. A disconnect with stale credentials returns `409` and preserves the replacement; an already-consumed callback cannot recreate a connection after disconnect.

### D51. How are GitHub refresh tokens protected?

Refresh is deduplicated per owner, identity is re-verified, credentials are updated with compare-and-swap and a refresh cannot resurrect a disconnected row or overwrite another identity.

### D52. How are Slack notifications made at-most-once?

A unique delivery claim is inserted per session/connection/event before posting. A conflict means another delivery already owns the event. Ambiguous network failures are recorded, not retried into duplicate messages.

### D53. How are Jira credentials handled?

Each user stores their own token encrypted. Jira requests require an allowed Atlassian HTTPS host, DNS validation, redirect rejection, bounded timeouts and Basic auth constructed server-side. Tokens never enter issue text or model context.

### D54. How are CI tokens protected?

Only SHA-256 hashes are stored; raw tokens are shown once. Tokens are suite-scoped, revocable and invalidated by archiving.

### D55. Can another user retrieve my screenshot by guessing a path?

Artifact routes require authentication and an owned session lookup, plus basename and extension whitelisting. Guessing a path alone is insufficient.

### D56. Are secrets redacted from logs/model context?

Password substitution and run redaction cover tool output, snapshots, events, inbox copies and logs for supplied test credentials. Integration tokens are server-side and not included in prompts. Secret-bearing provider errors are mapped to safe messages.

### D57. Is there generic per-IP rate limiting?

The app has per-user run/active-run/worker/step quotas and provider rate-limit handling, but no universal WAF-style per-IP rate limiter. Deployment-level protection is still recommended.

### D58. Is there RBAC?

No. The current identity model is authenticated owner. There are no org roles, reviewer roles, team libraries or admin consoles.

### D59. Is there an audit log?

No dedicated audit-log product. Sessions, executions and Jira comments provide operational history, but there is no immutable organization audit trail or export.

### D60. What is the data-retention story?

Runs, findings, suites, integrations and artifacts are retained by default. Per-run credentials are purged when the run ends or is stopped. There is no complete self-service retention/deletion policy UI yet.

### D61. What leaves the system to third parties?

Relevant target page content, snapshots, prompts/assertions and evidence context go to the configured LLM provider. Jira/GitHub/Slack data goes to those providers when the corresponding integration is used. Self-hosters can point to a local model endpoint.

### D62. Is QASCADE a security scanner?

No. It does not fuzz, exploit, scan ports, test auth bypass classes or assess infrastructure vulnerabilities. It tests user-visible browser behavior within authorization.

### D63. Could the browser download malware?

The worker downloads files into a controlled run directory and inspects text where supported. The worker should be treated as an untrusted-content execution environment; run it with container isolation and appropriate resource limits.

### D64. What if a target has CAPTCHA or bot defenses?

The agent records the blocker. A human may need to solve it; QASCADE does not promise bypassing anti-bot protections.

### D65. Is test-account data deleted after a suite run?

The suite’s saved account is intentionally reusable and encrypted. Per-run overrides are encrypted to the run and are not persisted back to the suite.

---

# Deep workflow behavior

### D66. How does Change Impact fetch code safely?

It pins GitHub API origins, refuses credentialed redirects, caps response bytes, fetches PR files and recursive trees at immutable SHAs, limits source to 250 files/4 MiB, skips symlinks/oversized files, validates UTF-8 and rechecks PR SHAs before returning evidence.

### D67. What happens if a PR changes during analysis?

The final PR fetch compares base/head SHA; a mismatch returns `409` and requires a fresh analysis. Snapshots cannot silently mix revisions.

### D68. What files can Change Impact analyze?

JavaScript/TypeScript source plus recognized `package.json`/`tsconfig`/`jsconfig` alias configuration. Other languages and non-JS/TS assets are explicitly reported as unsupported evidence gaps.

### D69. What makes an impact test mandatory?

Historical failed/blocked cases and the supplied smoke set for a broad/incomplete graph are enforced server-side. The model cannot satisfy selection by omitting a required case or inventing an ID.

### D70. Can Change Impact compare environments?

Yes, optionally base and changed deployments. The same stable case IDs run against both; outcomes map to regression/resolved/unchanged/inconclusive. It does not claim causation or pixel diff.

### D71. Does it deploy the PR?

No. QASCADE never builds or deploys repository code. A GitHub successful deployment URL may be used when present; otherwise the user supplies the changed URL.

### D72. What GitHub permissions are required?

Read-only Contents, Pull requests and Deployments, plus mandatory Metadata. Write permissions and broad OAuth App `repo` scope are rejected.

### D73. How does Jira retesting work?

A Jira-linked run loads open project issues, creates a retest worker with a case per issue, records outcomes, comments on each known issue with evidence and can file up to 15 new findings. It does not auto-change issue status.

### D74. Why can Jira retests be “unverified”?

The issue lacks a usable description, steps or expected behavior. QASCADE records a blocker rather than inventing a test assertion.

### D75. How are Jira comments kept safe?

Finding/issue text is inserted into ADF plain-text nodes, never raw markup. Evidence uses trusted app-origin URLs, and provider errors are sanitized.

### D76. How does Slack handle reconnects during a queued run?

A run snapshots connection ID, revision, channel ID and event policy. A later reconnect/change cannot redirect the existing run; credentials must still match the captured authorization lifetime.

### D77. How does Scenario Discovery avoid loops?

It tracks observed states/transitions and a frontier of untried actions, normalizes state identity, detects repeated states/loops and stops at explicit action/model/time budgets. Completeness is reported as exhausted, budget-limited, blocked or cancelled.

### D78. Can discovery silently perform dangerous actions?

No. Policies gate dangerous labels/actions; explicit authorization and interaction labels are required. Filtering is a safeguard, not a guarantee that a third-party site has no side effects, so staging is recommended.

### D79. What makes a suite execution immutable?

The execution stores a snapshot of the suite revision, selected definitions, target URL, fixture manifest and total enabled count. Later edits create a new suite revision and cannot rewrite past executions.

### D80. How does a suite handle failed versus blocked cases?

Any failed case makes the suite failed; without a failure, any blocker produces blocked. Missing/unverified/stopped/no-session remains incomplete. Only all selected cases passing and a complete session produces passed.

### D81. How does the suite scheduler prevent duplicates?

It locks due schedule rows with skip-locked claiming, advances `next_run_at` before launch, derives a deterministic request key from suite + due time, and re-checks the execution after commit.

### D82. How does CI retry safely?

The trigger requires a stable request key or `Idempotency-Key`. The same key resolves to the original execution; the unique `(suite_id, request_key)` constraint prevents a second row.

### D83. Can CI run a subset and call it green?

It can request selected cases, but a subset result must not be treated as a full-suite pass. The CI operator should gate on the suite scope they intend, and QASCADE labels the execution as partial.

### D84. How are integrations isolated per user?

Every connection row is keyed by owner + provider. The OAuth state and encrypted AAD include the owner/provider. Routes derive owner from the authenticated session, never from a client-supplied owner ID.

### D85. Why doesn’t natural-language “Jira” enable Jira automatically?

Jira write-back can create external issues and comments. It requires explicit composer settings and a captured connection snapshot; free-text keyword detection would be an unsafe implicit side effect.

---

# Database, scale and operations

### D86. Which tables are the source of truth?

Core tables include `qa_sessions`, `qa_jobs`, `qa_jira_issues`, `qa_guidance`, `qa_run_credentials`, `qa_integration_connections`, `qa_integration_oauth_states`, `qa_integration_notifications`, `qa_change_impacts`, `qa_regression_suites`, `qa_regression_suite_runs`, `qa_suite_*`, and `qa_scenario_discoveries`.

### D87. Why store session and suite payloads as JSONB?

It allows flexible nested cases/events with atomic revision saves and straightforward historical snapshots. The trade-off is projection/index maintenance for cross-record reporting.

### D88. What indexes exist?

Owner/created, parent/session, job claim/status, suite execution, scenario source, integration uniqueness and OAuth expiry, among others. The exact set is in `db/schema.sql`.

### D89. What is the main database scale bottleneck?

The Postgres queue and JSONB payload growth. Polling workers and frequent parent updates create load. At high scale, move the queue to a dedicated system, partition/archive sessions and object-store artifacts.

### D90. Can multiple worker hosts run safely?

Yes at the queue level, because claims use skip-locked. Artifacts and live frames still require shared storage; one shared volume assumes one host or a shared filesystem.

### D91. What happens at 100× current load?

Likely bottlenecks: model rate limits, Chromium memory, shared volume I/O, Postgres connections/queue contention and live-frame polling. You would need object storage, dedicated queue infrastructure, autoscaling worker pools, stronger observability and perhaps a separate event/stream layer.

### D92. Why is the queue single-attempt?

It prioritizes visible failure and avoids duplicate browser mutations after an ambiguous crash. A future durable retry design needs idempotency at the action level, not just job redelivery.

### D93. How are migrations handled?

`db/schema.sql` is applied through `scripts/migrate.mjs` in a transaction. It is idempotent for the current additive schema; destructive/legacy-table cleanup is documented separately rather than silently dropping data.

### D94. What is the healthcheck?

Docker checks `/api/runtime`; the healthcheck accepts `401` because the route is authenticated, and 401 proves the web process responds. A full readiness check could additionally test DB and worker queue health.

### D95. Is there observability/tracing?

There are structured session events, worker logs, console/network capture, job errors and healthchecks. There is no OpenTelemetry tracing, APM, metrics dashboard or alerting stack in the app.

### D96. What is the main browser resource risk?

Each worker launches Chromium, which is memory-heavy. Concurrency is bounded by env settings; container limits and worker replica sizing matter more than the model token budget for uptime.

### D97. Are artifacts automatically cleaned up?

There is no complete artifact-retention scheduler. Historical run/evidence files remain unless the operator manages the volume. Production needs a retention policy and backup/cleanup process.

### D98. What is tested currently?

159 unit/integration tests across queue/planner/suite/scenario/impact/integration/security paths, plus TypeScript and production build. Not every browser path is covered by automated tests; real browser/demo verification remains necessary.

### D99. What is the current live deployment proof?

The Docker web service is healthy on `localhost:3211` with two workers; the schema is applied; a live Jira-linked run completed; Jira issues/comments were verified; and a Regression Suite run returned 3 passed/1 failed/0 blocked/0 unverified.

---

# Business, competition and hostile questions

### D100. Why is now the right time?

Tool-calling models, reliable browser automation and cheap cloud execution are mature enough to combine. The missing layer is not “AI test ideas”; it is bounded, evidence-first execution with safe defaults.

### D101. What is the moat?

The hard part is the system around the model: execution isolation, evidence integrity, ownership, revision/freeze semantics, provider integrations, safe browser tooling and operational behavior. A prompt is easy to copy; the trust boundaries are not.

### D102. How would this make money?

Potentially SaaS seats/usage, self-hosted licences, enterprise SSO/RBAC/audit add-ons, or managed QA services. No billing or pricing system is implemented today; that is an explicit future business decision.

### D103. Who are the competitors?

Playwright/Cypress for deterministic code tests, mabl/Testim/QA Wolf for low-code or managed browser QA, test-management tools for case libraries, and generic AI agents for ad-hoc automation. QASCADE’s position is evidence-first autonomous browser work across multiple workflows.

### D104. What is the biggest adoption risk?

Trust calibration. Users may expect a green dashboard or full coverage; QASCADE deliberately reports blocked/incomplete evidence. The presentation must frame this as honesty, not failure.

### D105. What is the biggest technical risk?

A model manipulation or false inference during a high-stakes run. Evidence gates and human review reduce risk, but cannot eliminate probabilistic behavior.

### D106. What legal/privacy requirements apply?

Operators must choose what targets/content may be sent to the model and providers, use test accounts/staging data, and comply with GDPR/DPA/security obligations. QASCADE does not currently claim SOC 2, HIPAA or other certification.

### D107. What should not be promised to judges?

No guaranteed bug coverage, no zero-regression guarantee, no deterministic replay, no visual regression oracle, no production safety guarantee and no replacement of human QA.

### D108. What is the hardest engineering decision?

Separating probabilistic planning from deterministic execution and evidence. The model is allowed to reason broadly, but it cannot own IDs, statuses, quotas, evidence or provider secrets.

### D109. What did you intentionally not build?

A generic RPA bot, a load tester, a security scanner, a code-test framework, an auto-healing test recorder and a full enterprise test-management suite. Scope discipline is part of the product.

### D110. What happens if the model gets worse or is swapped?

The tool schema, planner validation, browser contract and evidence gates remain. A weaker model produces more errors/blocks; a different compatible model can be configured without changing the architecture.

### D111. What is the next 90-day roadmap?

Highest-value engineering work: formal evaluation corpus and precision/recall reporting, team/RBAC/audit, stronger CI/PR integration, deterministic replay for selected flows, flake analytics, object storage and retention controls.

### D112. How would you demo recovery if an external integration fails?

Switch to a completed run or a recorded Regression Suite execution, explain the provider prerequisite, and show the stored evidence. Never fake a live connection or claim a failed integration is working.

### D113. What is the strongest closing line?

> QASCADE turns a testing brief into bounded browser work, and turns the result into evidence a human can review.

---

# The hardest honest summary

QASCADE is strongest when the audience values **evidence over green checkmarks**.

It is weakest if the requirement is deterministic replay, complete coverage, native mobile/API testing or enterprise governance today.

The winning framing is:

> “We built the execution and trust layer for AI browser testing—not just another test-plan generator.”
