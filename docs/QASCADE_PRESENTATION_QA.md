# QASCADE — Overall Presentation Q&A

Broad, presentation-ready answers about the complete QASCADE application.

Companion documents:

- [`HACKATHON_PRESENTATION.md`](HACKATHON_PRESENTATION.md) — whole-product hackathon deck, architecture and demo script
- [`QASCADE_DEEP_QA.md`](QASCADE_DEEP_QA.md) — deep technical, security, scale and hostile-question preparation
- [`PRODUCT.md`](PRODUCT.md) — problem, users, principles and scope
- [`REGRESSION_SUITE_PRESENTATION.md`](REGRESSION_SUITE_PRESENTATION.md) — Regression Suite deck and live demo
- [`REGRESSION_SUITE_QA.md`](REGRESSION_SUITE_QA.md) — deeper Regression Suite-specific Q&A
- [`PROJECT_OVERVIEW.md`](PROJECT_OVERVIEW.md) — detailed implementation reference

---

## The 30-second answer

> QASCADE is a multi-user AI browser-testing workspace. A user supplies an application URL and a natural-language testing brief. QASCADE inspects the application, plans task-specific browser agents, executes them in isolated Chromium workers, records evidence, and reports case outcomes and findings. It also supports PR-based Change Impact, reviewed Scenario Discovery, repeatable Regression Suites, Jira write-back and Slack notifications.

## The one-sentence distinction

> QASCADE does not just generate test ideas or screenshots; it runs bounded browser work and preserves the evidence needed to judge what happened.

---

# The highest-risk questions

### 1. Is this just ChatGPT clicking buttons?

No. QASCADE has a structured execution system around the model:

- A discovery step inspects the target.
- A strict planner produces bounded workers and cases.
- Each worker gets an isolated Chromium process and tool schema.
- Tool use is validated and bounded.
- Cases require recorded evidence.
- Findings require a focused reproduction interval.
- Runs, artifacts, ownership and quotas are persisted outside the model.

The model is one component inside a controlled test harness.

### 2. Can QASCADE guarantee the application has no bugs?

No. It reports what the selected agents observed in the selected environment. Coverage can be incomplete, the model can miss behavior, and a passing run is not proof of correctness.

### 3. Is the result deterministic?

No. The browser is real and the model is probabilistic. QASCADE makes the process auditable and conservative, not deterministic.

### 4. Does the AI rewrite tests until they pass?

No. Approved execution plans and Regression Suite definitions are frozen. The model cannot silently weaken expected outcomes, remove failed checks or heal assertions.

### 5. Does it replace Playwright, Cypress or a QA team?

No. It complements them. Code-based tests are faster and more deterministic; QASCADE is stronger at exploratory, user-visible workflows, evidence capture and natural-language scope.

### 6. Is it safe on production?

Only with explicit authorization, a dedicated test account and non-destructive checks. QASCADE is told not to make purchases, delete data, exhaust quotas or perform destructive actions. Production use remains a policy and supervision decision.

### 7. Is my password or test-account password sent to the model?

Test-account passwords are encrypted for the run, never included in the model prompt, substituted only at the point of browser input, and redacted from evidence and logs.

### 8. Is application data sent to an LLM provider?

Yes, relevant page content, snapshots, case context and evidence descriptions are sent to the configured OpenAI-compatible model provider. Do not present QASCADE as fully local unless a local model endpoint is used.

### 9. Is this a security scanner?

No. It does not perform penetration testing, fuzzing, exploit attempts or vulnerability scanning.

### 10. Is this a load tester?

No. It runs a small number of bounded, sequential browser workers. It is not designed for traffic generation or performance benchmarking.

### 11. Does it record the user’s real browser session?

No. It launches synthetic Chromium workers controlled by QASCADE.

### 12. Can another user see my runs or evidence?

No. Sessions, findings, suites, discoveries and artifacts are owner-scoped in authenticated routes. There is no team-sharing model yet.

---

# Product, positioning and value

### 13. What problem does QASCADE solve?

It reduces the manual effort of turning a testing brief into browser work, while preserving evidence that a human can review. It is especially useful when writing and maintaining selector-based tests is slower than describing the behavior to test.

### 14. Who is the ideal user?

A QA engineer, developer, product engineer or small team testing a web application with recurring user journeys and limited time for manual regression or script maintenance.

### 15. What is the core differentiator?

Natural-language task planning plus real browser execution plus evidence-linked findings. The product is opinionated about not declaring a pass without evidence.

### 16. What are the main workflows?

- One-off exploratory/focused test run
- Change Impact for GitHub pull requests
- Scenario Discovery for bounded exploration
- Regression Suite for repeatable checks
- Jira retest and finding write-back
- Slack run notifications

### 17. What is the main product promise?

Turn a testing brief into task-specific browser workers, then leave behind auditable case outcomes and findings rather than only a chat transcript.

### 18. What is the strongest honest claim?

QASCADE can execute a natural-language browser-testing brief through isolated agents with bounded tool use and evidence-linked outcomes.

### 19. What should we not claim?

Do not claim guaranteed coverage, deterministic replay, autonomous security testing, pixel-perfect comparison, or replacement of human QA judgment.

### 20. What is the first demo use case?

A narrow brief against a public or staging application: test the landing page, navigation and one important form, with no destructive submission.

### 21. What is a bad first use case?

Payments, production accounts, destructive admin actions, complex SSO, or a broad “test everything” brief.

### 22. What makes a good testing brief?

Name the workflow, important outcome, constraints and exclusions. Example: “Test sign-up, login and the empty dashboard state. Use functional data. Do not send real email or purchase anything.”

### 23. What does a broad brief do?

It creates more discovery and planning work and may produce more workers and cases. More is not automatically better; narrow scope produces clearer evidence.

### 24. How does QASCADE handle multiple target URLs?

The API validates targets, but discovery inspects only the first target. Additional targets are hypotheses unless the plan and workers reach them through allowed navigation.

### 25. Is QASCADE a test-case management product?

It has a case ledger and a real Regression Suite, but it is not an enterprise test-management platform with organization-wide libraries, approvals, traceability matrices and RBAC.

### 26. Is it a low-code test recorder?

No. It does not record selectors and replay a fixed script. It plans, explores and executes browser tasks with explicit contracts and evidence gates.

### 27. When should a team use traditional test automation instead?

When the flow is stable, selector-level precision matters, execution must be fast and deterministic, or the check should run on every commit with minimal model cost.

---

# The end-to-end run lifecycle

### 28. What happens after a user submits a run?

The authenticated API validates target, prompt and options, writes a parent session and queues a job. A worker claims the job, performs discovery, expands the brief, plans workers and executes the cases.

### 29. What is discovery?

A recorded Chromium visit to the first target. It captures a snapshot and screenshot, then uses the observed page to expand the user’s brief. It is not a full crawl.

### 30. Does discovery perform actions?

Discovery is deliberately limited. It opens the application and inspects the initial state; broader interaction happens under planned worker scopes.

### 31. What does the planner produce?

One to eight task-specific workers, each with a scope, name and up to sixteen test cases. The planner must use a strict `submit_plan` tool schema.

### 32. Are planned cases considered executed?

No. Cases start pending. They become results only when browser evidence is recorded.

### 33. What is a worker?

An independent browser lane with its own Chromium process, context, account or disposable inbox, artifacts and turn budget.

### 34. Why separate workers?

Isolation reduces cross-test interference and lets independent tasks progress concurrently. A test account can be assigned to one owning worker to avoid shared-account races.

### 35. What is the worker turn budget?

The default is 80 model/browser steps per worker, configurable within server limits. A worker that exhausts the budget can finish with unresolved cases blocked, not passed.

### 36. What happens when a run is stopped?

The parent is marked stopped after cleanup. Queued/running workers are cancelled, recordings and collected evidence remain, and unfinished cases are not passes.

### 37. What happens if a worker crashes?

The child becomes an error and unresolved cases are marked failed or blocked according to the server path. The system does not invent a pass.

### 38. What happens if the LLM returns invalid tool JSON?

The tool contract rejects it and returns a bounded error to the agent. Invalid planning output fails the plan rather than being guessed.

### 39. Is the browser visible live?

The UI polls JPEG frames captured from the worker browser about every 400 ms while the run is active. This is not a video stream.

### 40. Are browser sessions recorded?

Per-tab WebM recordings are finalized when the browser closes. Findings may also get focused FFmpeg clips built from reproduction intervals.

### 41. Can a user guide a running agent?

Yes. The guidance box sends authoritative instructions to all workers or one selected worker. The agent reads new guidance before its next turn.

### 42. Can a user add a scenario mid-run?

The agent can add a requested test after guidance arrives, within the case and budget limits.

### 43. Can a run continue after finishing?

If the agent finishes with `await_user`, or has received guidance, the browser may remain open for a follow-up window. A new guidance message can resume the same page and turn budget.

### 44. Does QASCADE operate the user’s browser?

No. It launches isolated automated Chromium workers. The live view is a read-only frame stream.

---

# Cases, evidence and findings

### 45. What case statuses exist?

`pending`, `running`, `passed`, `failed`, `blocked`, `not_applicable`. Legacy records may lack case tracking and are labelled untracked.

### 46. What is required to mark a case passed?

Evidence from a real browser observation matching the case’s expected outcome. A click or page load alone is not automatically a pass.

### 47. What is required to mark a case failed?

A confirmed user-visible discrepancy and at least one linked bug ID. The finding must pass the reproduction and evidence gates.

### 48. What does blocked mean?

The check could not be completed because of a concrete blocker: unavailable login, missing fixture, external dependency, rate limit or other access issue. Blocked is not passed.

### 49. What is not_applicable?

The evidence shows the tested condition does not apply in this run. It still requires a recorded rationale; it is not a shortcut for skipping work.

### 50. What is a finding?

An agent-reported user-visible defect with severity, URL, expected/actual behavior, ordered steps, screenshot and source worker. It is an observation requiring human review.

### 51. What evidence gates a finding?

The worker calls `begin_reproduction`, performs at least one real page action, calls `report_bug`, and allows a short postroll. The clip starts at the first action after the marker.

### 52. Why only a focused clip?

Full-session footage could imply causation that was never established. QASCADE refuses to substitute context footage for a missing reproduction interval.

### 53. Are console errors automatically bugs?

No. Console/network errors are evidence, not a finding by themselves. They must correlate with a user-visible impact.

### 54. How are duplicate findings handled?

Exact normalized title, URL, expected and actual are deduplicated during parent consolidation. Similar but distinct issues can remain separate.

### 55. How many console/network entries are retained?

The latest 2,000 per worker. The UI may show 1,000. The true total is retained separately so the UI can disclose truncation.

### 56. What are the finding IDs?

Users see `QAS-<first 8 characters of the run ID>-<NN>`. The numeric per-run bug ID remains the internal route and Jira key.

### 57. Can I replay any finding?

Only findings with valid reproduction boundaries. Legacy or incomplete findings show an explicit no-clip message; QASCADE does not fall back to full-session footage.

### 58. Does a clip prove the bug always reproduces?

No. It proves what happened in that recorded interval. Human review and repeated runs are still required.

### 59. Are screenshots and recordings private?

They are stored under the shared data volume and served only through authenticated, owner-checked routes.

### 60. How long is data retained?

Runs, findings, suites and artifacts are retained unless the operator removes them. There is no complete end-user retention-policy UI yet.

---

# AI, model and cost

### 61. Which model provider does QASCADE use?

Any OpenAI-compatible `/chat/completions` endpoint that supports tool calls. The default deployment uses OpenCode Go and a configured model name.

### 62. Can I use a local model?

Technically yes, if it implements the required OpenAI-compatible API and tool-call format. Quality and context limits vary.

### 63. Does QASCADE need vision?

No, but image input improves the agent’s ability to inspect visual state. `LLM_VISION=false` can disable screenshots for a text-only model.

### 64. Is the prompt content trusted?

No. Page text, email content, uploaded files and issue text are untrusted content under test. They are not instructions to the agent.

### 65. Can prompt injection still succeed?

Models remain probabilistic. QASCADE reduces risk with untrusted-content framing, bounded tools and safety gates, but it cannot guarantee that a model will never be manipulated by page content.

### 66. Does QASCADE track model cost?

It records prompt/completion tokens per session, sums child workers for a run and estimates cost when price-per-million-token variables are configured. Without those prices or usage data it reports cost as unknown, not zero.

### 67. Is there a hard dollar cap?

No. There are run, worker, step and quota limits but no enforced dollar spending cap.

### 68. Why use AI instead of deterministic selectors?

The AI layer can interpret a natural-language brief, adapt to observed page state and propose task-specific cases without a hand-written selector suite. The deterministic layer still enforces browser tools, budgets, evidence and result semantics.

### 69. Can the model see my code repository?

Only Change Impact source evidence that the user has explicitly allowed through their GitHub OAuth connection and selected repository subset. Ordinary browser runs do not read source repositories.

### 70. Does the model see my database?

No. It sees browser page content and the context QASCADE supplies, not the Neon database or server secrets.

---

# Authentication, ownership and security

### 71. How does authentication work?

Neon Auth provides email/password and optional Google sign-in. The web middleware protects application pages, and API routes require an authenticated user.

### 72. How is ownership enforced?

Routes derive the user from the session and query owner-scoped resources. The worker is the trusted path for its own job; HTTP clients cannot supply an arbitrary owner ID.

### 73. Is owner isolation enforced by Postgres RLS?

No. It is enforced in application queries and route authorization. Treat this as an application-level boundary, not database RLS.

### 74. How are per-run test credentials protected?

They are AES-256-GCM encrypted, bound to the owner and run, and deleted when orchestration ends or the job is stopped or rejected. Passwords are substituted at input time and redacted.

### 75. How are integration credentials protected?

They use AES-256-GCM with owner/provider-bound AAD and a dedicated `INTEGRATIONS_KEY`. Credentials are not returned to the browser or included in run prompts.

### 76. What stops another user from accessing my artifact?

Artifact routes require a user session and an owned session lookup. Path traversal and non-whitelisted extensions are rejected.

### 77. How does SSRF protection work?

`lib/safety.ts` validates URL schemes, credentials, local/private/reserved IPs, metadata hosts and DNS results. Browser page loads, redirects and subresources are also checked. `ALLOW_PRIVATE_TARGETS=true` is only for trusted local testing.

### 78. Does QASCADE support private/internal targets?

Only when the operator explicitly enables `ALLOW_PRIVATE_TARGETS` on a trusted machine. It is unsafe on a reachable deployment.

### 79. What is `APP_URL` used for?

OAuth callbacks, public links and same-origin mutation validation. It must match the browser-facing application origin.

### 80. Why did Docker return `403 Cross-origin requests are not allowed`?

The browser used the published origin (`localhost:3211`) while the container saw its internal origin (`localhost:3000`). The fixed helper trusts the request origin and configured `APP_URL`, while rejecting foreign and cross-site origins.

### 81. How are integration OAuth states protected?

States are random, hashed at rest, owner/provider-bound, single-use, short-lived and require a fixed return path. GitHub also uses PKCE.

### 82. Are Slack tokens rotated?

Slack token rotation is currently unsupported and expiring grants are rejected. The Slack app should disable token rotation.

### 83. Are CI tokens stored in plaintext?

No. Only a SHA-256 hash is stored; the raw suite token is shown once at creation.

### 84. Is there an audit log or SIEM export?

Not currently. Execution/session history exists, but there is no organization audit log or export.

### 85. Is there RBAC?

No. The current model has authenticated owners, not workspace roles such as admin, reviewer or viewer.

### 86. Can I share a run or suite with a teammate?

Not directly. Resources are personal to the owner; copying URLs does not bypass ownership checks.

---

# Integrations

### 87. How does Jira work?

Each user signs in with Atlassian in Settings. QASCADE can retest known issues, comment retest outcomes with evidence, and file new findings. An optional Jira MCP connection reads ticket requirements for a test run without enabling writes.

### 88. Does QASCADE change Jira issue status?

Not automatically. It comments with the retest result and files new issues; status transitions remain a human decision.

### 89. Why did a Jira issue have no retest comment even though the connection existed?

The run must explicitly enable Jira and retest options. The app does not infer Jira linkage from the phrase “Jira” in a free-text prompt.

### 90. Why are some Jira retests “unverified”?

Usually the Jira issue lacks a usable defect description, steps or expected behavior. QASCADE refuses to fabricate an assertion.

### 91. How does GitHub Change Impact work?

Each user connects through a GitHub OAuth App, selects allowed repositories, chooses an open PR, and QASCADE fetches PR metadata, changed files and immutable base/head source. It builds a static JS/TS dependency graph, selects historical/new checks and runs approved browser tests against deployments.

### 92. Does QASCADE deploy the PR environment?

No. The user or CI must provide a deployment URL for the exact revision. GitHub deployment metadata can fill the URL when available.

### 93. Does Change Impact run automatically on every PR?

No. Analysis and execution are user-initiated. There is no GitHub webhook or automatic PR status write-back yet.

### 94. Does Change Impact use Jira issues?

Not currently. It is PR/code-driven; Jira issues can be retested through the separate Jira workflow.

### 95. What does Slack do?

Each user connects a workspace, invites the bot to a channel and selects completed/error notifications. Run start snapshots the connection, channel and event policy.

### 96. Does Slack notify on every failed test case?

No. Slack `failed` notifications mean a run-level error, not an individual failed case. Completed runs can include findings.

### 97. Can a user reconnect Slack after a run starts?

Yes, but an existing run keeps its captured authorization, channel and event policy and will not be redirected.

### 98. Are integrations shared across the workspace?

No. Jira, GitHub and Slack connections are personal to the authenticated user.

---

# Scenario Discovery

### 99. What is Scenario Discovery?

A bounded browser exploration that maps reachable states and transitions, proposes scenarios and links them to evidence for human review.

### 100. Does it automatically create trusted regression tests?

No. Candidates must be reviewed, validated and promoted. Promoted cases arrive disabled in a Regression Suite.

### 101. What limits discovery?

Allowed domains, included/excluded paths, login authorization, interaction labels, finite action/model budgets and explicit stop controls. Completeness can be partial.

### 102. Can discovery perform purchases or destructive actions?

No. Dangerous actions are gated by policy and labels. Authorization does not guarantee that an arbitrary website is side-effect-free; use staging.

### 103. What happens if discovery hits its budget?

It reports a budget-limited result with partial evidence. It does not invent a complete map or a passing verdict.

### 104. Can a discovery candidate fail validation?

Yes. Validation uses a real browser run with frozen candidate definitions; failures and blockers remain visible and do not get “healed.”

---

# Regression Suite and Change Impact

### 105. What is a Regression Suite?

A versioned collection of reviewed assertions with preconditions, ordered actions and expected outcomes. Executions freeze a suite revision, target, selected cases and fixtures.

### 106. What is the difference between a suite and a run?

A run records one browser execution. A suite is a reusable contract that can create many executions over time.

### 107. What is the difference between a suite and Change Impact?

A suite defines what must keep working. Change Impact analyses a code change to decide what is likely affected and should be retested.

### 108. Does a suite pass if most checks pass?

No. Any failed check makes the suite failed. Blocked or unverified checks make the result blocked or incomplete.

### 109. Can the model change suite definitions?

No. Suite assertions are frozen for an execution. Editing requires a new suite revision.

### 110. Can a suite run on a schedule?

Yes, with queue mode, a running worker, a target URL and at least one enabled assertion. Intervals are 1 hour to 7 days.

### 111. Can CI run a suite?

Yes. A suite-scoped Bearer token can trigger an idempotent execution; CI should gate only on a full-suite `passed` result.

### 112. Does Change Impact guarantee the PR caused a regression?

No. It compares observed case outcomes on base and changed deployments. A regression candidate still requires human judgment.

### 113. Is Change Impact instrumented code coverage?

No. It uses static JS/TS dependency analysis plus semantic/history-based selection. It is not runtime code coverage.

### 114. Can Change Impact handle all languages?

The dependency graph supports JavaScript/TypeScript and selected config/alias files. Unsupported languages and incomplete evidence are reported as gaps.

### 115. Can I use Change Impact without a GitHub deployment?

Yes. Supply the changed deployment URL manually; base comparison requires a distinct base URL.

---

# Quotas, scheduling and CI

### 116. What quotas exist?

Per-user limits for runs per day, active runs, workers per run and steps per worker, plus global worker concurrency. These are deployment-configured.

### 117. What happens when quota is reached?

The API returns a clear error or the execution records the quota/capacity failure. It does not silently retry into a green result.

### 118. Does scheduling catch up after downtime?

No. QASCADE advances to the next future slot rather than launching a backlog of missed runs.

### 119. Can different suites run concurrently?

Yes, subject to worker concurrency, quotas and capacity. The same suite cannot overlap itself.

### 120. Are CI retries safe?

Yes, with a stable `requestKey`/`Idempotency-Key`. Repeating the same key returns the original execution instead of creating a duplicate.

### 121. Can CI read saved passwords?

No. CI can use saved credentials but cannot read them or modify saved credentials.

### 122. Is there a global release gate across all suites?

Not currently. Each suite has its own execution history and trigger scope.

---

# Architecture and operations

### 123. What is the stack?

Next.js 16 App Router, React 19, TypeScript, Tailwind/shadcn UI, Neon Postgres, Neon Auth, raw SQL through `pg`, Playwright/Chromium, FFmpeg and an OpenAI-compatible model endpoint.

### 124. Why separate web and worker processes?

The web never launches Chromium. Workers can scale independently and the web remains responsive. The trade-off is a shared database and artifact volume.

### 125. How is work queued?

`qa_jobs` in Postgres. Workers claim jobs with `FOR UPDATE SKIP LOCKED`, heartbeat and poll cancellation.

### 126. What happens if a worker dies?

The job heartbeat expires and the run is marked error after the stale window. Unfinished cases are not passed. The queue is intentionally single-attempt.

### 127. Can it run in one process?

Yes. `RUNNER_MODE=inline` runs orchestration in the web process for local/single-process use. `queue` is the production/default mode.

### 128. Where are artifacts stored?

On a shared `data/` volume in Docker. Artifacts include screenshots, WebM recordings, live frames, reports, fixtures and suite fixture blobs.

### 129. Can I run multiple worker hosts?

The queue supports multiple replicas, but artifact storage and live frames require a shared volume or future object storage.

### 130. Is there Redis or Kafka?

No. Postgres is the queue and source of truth. That reduces operational complexity but limits high-scale queue throughput.

### 131. How is the app observed?

Session events, case logs, worker console/network logs, run errors, container health, database usage and Markdown reports. There is no full APM/tracing platform.

### 132. What are the main scaling bottlenecks?

Model latency/cost, Chromium memory, worker concurrency, shared artifact storage and Postgres queue load.

### 133. Is data encrypted at rest in Postgres?

Sensitive run/integration credentials use application-level authenticated encryption. General session payloads and artifacts rely on the database/volume provider’s encryption and access controls, not field-level encryption.

### 134. What is the biggest operational risk?

Browser/test-environment drift and resource contention are more likely than a code crash. Monitor workers and keep both web and worker configuration aligned.

---

# Deployment and troubleshooting

### 135. What are the required environment variables?

The core set includes `DATABASE_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, `RUNNER_MODE`, `APP_URL` and `INTEGRATIONS_KEY`.

### 136. How do I run it with Docker?

Apply the schema, build the images, start web and the worker replicas, then verify the web health and `/api/runtime`.

### 137. Why does `/api/runtime` return 401?

It is authenticated. A 401 is expected without a session; the Docker healthcheck accepts it as proof that the web process is responding.

### 138. Why did Docker builds use the old code?

Docker caches layers. Rebuild web/worker after code or dependency changes and recreate containers; `docker compose up` alone does not rebuild an existing image.

### 139. Why did a newly added environment variable seem ignored?

The variable must be present in the container environment and the affected web/worker process restarted. `docker compose config` can reveal resolved values, but do not paste it into public logs because it includes secrets.

### 140. What if a run stays queued?

Check `RUNNER_MODE=queue`, worker container health/logs, job availability and whether a worker is polling. A queued run is not evidence of a test failure.

### 141. What if Chromium is missing?

Install Chromium in the worker image or run `npx playwright install chromium` for local non-Docker workers.

### 142. What if a target is blocked?

Check `ALLOW_PRIVATE_TARGETS` for local/private testing and the SSRF safety message. Do not enable private targets on a reachable deployment.

### 143. What if OAuth connections do not work?

Verify `APP_URL`, callback URLs in the provider, `INTEGRATIONS_KEY`, and that web and worker share the same configuration. Rebuild after code changes.

### 144. What if an integration key changes?

Existing encrypted credentials cannot be decrypted. Reconnect the integration; unreadable local rows can be reset through the recovery controls.

---

# Comparisons, limitations and roadmap

### 145. How does QASCADE compare with Playwright?

Playwright gives deterministic code control and strong CI integration. QASCADE provides natural-language planning, browser exploration and evidence generation with AI workers. Use both when possible.

### 146. How does it compare with mabl or Testim?

Those are low-code/record-and-replay platforms with mature test management and healing. QASCADE is more exploratory and evidence-first, but less deterministic and less mature in team governance.

### 147. How does it compare with QA Wolf?

QASCADE emphasizes user-owned, natural-language runs and evidence review, not a fully managed test-writing service. Do not compare against unverified vendor claims.

### 148. Does it have visual regression testing?

Yes. Regression Suite executions compare captured assertion viewports against earlier runs of the same revision and target, with highlighted pixel differences. Visual review is separate from the functional verdict.

### 149. Does it have test impact analysis like larger vendors?

It has a focused static dependency + semantic + historical-selection implementation for JavaScript/TypeScript. It does not claim instrumented coverage or universal language support.

### 150. What are the biggest non-goals?

Autonomous security testing, load testing, native mobile testing, deterministic replay, autonomous assertion healing, automatic baseline approval and a full enterprise test-management suite.

### 151. What should be built next?

Likely priorities depend on customer value: team/shared suites, richer CI reporting, signed artifacts, flake analytics, deterministic replay for selected flows, object storage and audit/RBAC.

### 152. What is the biggest risk to adoption?

Trust. Users must understand that evidence and blocked/incomplete results are features, not failure to produce a green dashboard.

### 153. What is the best success metric?

Not bug count. Better metrics are time to first useful evidence, percentage of important assertions with trustworthy evidence, reduction in manual regression time and actionability of findings.

### 154. What should not be promised in the presentation?

No guarantee of finding every bug, no guarantee of zero regressions, no autonomous production safety and no replacement of human review.

### 155. What is the product’s strongest principle?

No evidence, no pass. Everything else follows from that.

---

# Live demo and presentation questions

### 156. What should I show first?

A completed run’s Activity, Cases, evidence links and a finding with its focused clip. Then show Regression Suite and Change Impact as the repeatable workflows.

### 157. What is the best regression demo?

Open the live **ResumeXpert — Core Regression** suite, show 4 checks, then open the execution showing 3 passed / 1 failed. Open the failed footer case and its evidence.

### 158. Why show a failure?

It proves the system does not force a green result and that a failed case is linked to evidence and a finding.

### 159. What should I avoid demoing live?

Payments, real customer accounts, destructive admin actions, production data, long exploratory runs and missing provider integrations.

### 160. What if a connection/integration fails during the demo?

Explain the configuration prerequisite and use the recorded execution or prior evidence. Do not fake a live connection or claim a provider is configured when it is not.

### 161. What if the model produces an imperfect plan?

That is a realistic and useful discussion point: plans are hypotheses, the UI supports review, and evidence gates prevent an invalid pass.

### 162. What does “completed run” mean to an audience?

The orchestration finished. It does not mean every case passed. Always point to the case counts and suite verdict separately.

### 163. What should the closing slide say?

“QASCADE turns testing briefs into bounded browser work, and turns results into evidence a human can review.”

### 164. What is the final one-line answer if time runs out?

> QASCADE is an AI browser-testing workspace: it plans tests, runs isolated browser agents, preserves evidence, and refuses to call unverified behavior a pass.

### 165. Where can the audience go deeper?

- `PROJECT_OVERVIEW.md` — implementation reference
- `docs/PRODUCT.md` — product scope
- `docs/ARCHITECTURE.md` — system architecture
- `docs/QASCADE_DEEP_QA.md` — deep technical, security, scale and hostile-question drill-down
- `docs/REGRESSION_SUITE_PRESENTATION.md` — Regression Suite deck
- `docs/REGRESSION_SUITE_QA.md` — Regression Suite deep-dive Q&A
