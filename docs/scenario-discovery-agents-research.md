# Scenario Discovery: agent-based competitor research

Research date: 2026-12-09. Scope: Momentic (including current Mo), QA.tech, QA Wolf, mabl, and Checksum. Official operational documentation is preferred; first-party engineering articles and release announcements are labeled separately. No vendor accounts, trials, application changes, or product execution were used. **Documented** means the vendor describes a concrete workflow, not that its implementation or effectiveness was independently verified. **Claim only** means positioning without sufficient operational detail. **Not established** means the reviewed public sources do not settle the question, not that a capability is absent.

**Definition:** scenario discovery finds candidate user journeys and meaningful assertions. Running an existing test, selecting impacted tests, repairing selectors, and summarizing one screenshot are not themselves discovery. Discovery, editable candidate creation, executable authoring, and activation into recurring coverage are separate stages.

## Key findings

| Vendor | Evidence-backed discovery input and mechanism | Candidate/output and promotion | Important qualification |
| --- | --- | --- | --- |
| **Momentic / Mo** | Brief + URL/build, expected behavior, accounts/data, uploaded plans, repositories/diffs and connected specs; session agent plans coverage and dispatches parallel investigators. Separate agents reproduce suspected functional bugs. [M1–M3] | Observed test cases and evidence-rich session report; explicit **Write regression test** produces repository YAML, optionally a draft PR, reviewed before CI inclusion. [M4–M5] | An exploratory session and a reusable regression test are different products/artifacts. Legacy cloud editor and Copilot are deprecated; Mo is not. [M6] |
| **QA.tech** | Goal-directed interactive crawl, reusable authenticated browser state, persistent page/action graph and LLM-clustered feature graph; semantic retrieval of knowledge + requirements generates candidates. PR reviews identify coverage gaps as well as select existing tests. [Q1–Q5,Q7] | Chat proposals → Add Selected Tests → draft with first-run generated steps → review/activation. PR-created drafts have a separate post-merge promotion policy. Definitions have revisions. [Q5–Q8] | Best public operational description of crawl budgeting and per-iteration evidence in this group. General PR overview and dedicated lifecycle docs are not fully consistent; use the narrower lifecycle contract. |
| **QA Wolf** | Real browser computer-use exploration, supplied test plans, or user-guided interaction → plain-English Arrange-Act-Assert outlines. Prompt-to-test authoring walks the app before writing code; recording is separately replay-validated. [W1–W4] | Coverage map/outlines → editable Playwright/Appium flows in a workspace repository. Review/activation is channel-dependent: GitHub-requested flows are automatically activated after passing. [W5–W6] | Coverage Mapping says exploration is prompted, not automatic continuous recrawling. Current loops can separately schedule open-ended agent tasks. [W1,W7] |
| **mabl** | Prompt/specification + workspace tests/flows/screenshots → reviewed outline → live authoring. Current CLI also documents exploratory browser tasks/change exploration and a handoff from proposed work items to authoring. [A1–A3] | Native mabl tests/flows and versioned objectives; TIA gap-to-authoring is opt-in. Knowledge Graph distinguishes checked features from merely traversed ones. [A3–A6] | The Knowledge Graph is built from existing cloud test activity, not an inventory of untouched application areas. Exploration does not itself save a test. Mobile generation is outline-only. [A2–A3,A6] |
| **Checksum** | Current engineering description: source analysis + live exploration + optional recorded walkthrough; checks existing coverage for gaps. Earlier SDK description also documents collecting anonymized usage patterns to detect real-user flows. [C1–C2] | Generated Playwright → independent review → normalization → runtime verification → customer-repository PR. Current PR integration and browser capture are described in releases. [C1,C3–C4] | Most detail is first-party engineering/product material, not a complete public operating guide. Do not equate today's optional walkthrough with continuous production-session ingestion, or assume the older SDK is still mandatory. |

## 1. Momentic: Mo exploration versus repository test authoring

### Current product boundary

**Documented:** Mo bug-bashes an app from a brief; separate repository tests provide repeatable regression coverage. Current targets include hosted-browser URLs (production, previews or tunneled local apps), PR previews, uploaded iOS/Android builds, and organization-enabled macOS desktops. Mo does not build app binaries. [M1]

**Deprecated:** Momentic explicitly deprecates the legacy cloud test editor, cloud-hosted `queue tests`/`queue suites`, and **Momentic Copilot**. Current regression definitions are repository YAML authored through CLI/local editor or a coding agent with MCP. Dashboard results, Mo web/CLI sessions, and hosted browsers controlled by `momentic run` remain supported. Do not describe old Copilot as the current discovery feature. [M6]

### Inputs and what they actually do

- **Brief:** supplies target, flows in scope/out of bounds, observable expected behavior, account roles, permitted test data, and prohibited side effects such as payments, deletions and outbound email. Mo plans coverage within that boundary rather than requiring every click. Uploaded specs/test plans and documents reachable through configured MCP integrations can supply the brief/context. [M1–M2]
- **Code/PR:** workspace repositories give code and diffs for planning/debugging; a PR target reads its diff and tests the corresponding preview. A diff-window brief can ask Mo to identify and verify flows touched by recent commits. This is new exploratory checking, distinct from a command that merely selects existing regression tests. [M1–M3]
- **URL:** launches an interactive target; it is not documented as sufficient by itself to infer all business expectations. The brief explicitly asks the user to supply intended outcomes and unusual behavior. [M1–M2]

### Exploration, candidate evidence and review

**Documented orchestration:** a session agent plans coverage, dispatches investigators, reads their results and removes duplicate bugs. Each investigator explores in its own browser/device. A separate bug reproducer starts the suspected functional flow from a clean session with equivalent authentication/setup/data. Unreproduced functional behavior is not added as a confirmed bug; static findings such as typos use screenshots. [M1]

Mo records the flows agents execute as **test cases** with account, prerequisites, steps, status and linked bugs. Recording is configurable, including a per-session `--no-test-cases` option. The report distinguishes verified, issues found and blocked; lists exercised controls as checked/failed/partial/out of scope; and carries expected/actual behavior, reproduction steps and evidence. A zero-bug report explicitly does **not** establish that every requested flow was exercised. [M4]

Reports persist with sessions and can be exported: findings, verdicts, triage decisions, per-bug details/issue drafts, screenshots, recordings, network/console logs and rrweb replays. Raw replay/network artifacts may span more than the reproduction window; sharing requires sensitive-data review. These recordings document the agent's work, not a passive production-user telemetry collector. [M4]

### Persistence and promotion

**Explicit promotion:** choose **Write regression test** on a finding with Coder enabled. With repository write access it creates a draft PR; without that access it writes files on the session machine for download. The output is Momentic YAML and should fail at the bug assertion until the product is fixed. Review the test/draft PR before adding it to a CI suite. A user's own coding agent can instead use exported setup, repro steps, expectations and evidence to author the test. This is not automatic activation of every observed Mo case. [M5]

### Authentication, safety, incremental rediscovery and limits

- Saved environments supply `BASE_URL`, variables and described test users. Sensitive environment values cannot be revealed after saving. Account descriptions help Mo choose the appropriate role. Setup/teardown endpoints and payloads can be specified in the brief. [M3]
- For MFA/one-time codes, Mo can sign in once and share saved authentication state within the sandbox; sub-agents still have fresh browser contexts. Credentials/auth state should stay out of public report fields, but recordings may capture visible sign-in information. Dedicated accounts and evidence review remain necessary. WAF/deployment protection and private targets need explicit access configuration/tunnels; repeatedly blocking AWS WAF challenges cannot simply be bypassed by the agent. [M7]
- Separate browsers do not isolate shared backend records/accounts. Supply disposable data and isolation rules. Prohibited actions are documented brief instructions; a comprehensive technical side-effect enforcement system is **not established**. [M1–M3]
- You can steer a session, supply missing access/data and ask for gaps to be retried. Schedules save the prompt/configuration and start **new sessions**; diff-window/PR briefs focus later exploration on changes. Cross-session graph identity, candidate-merging rules and coverage-completeness algorithms are **not established**. [M2,M4,M8]
- Hosted web browsers can be blocked by OS dialogs or another desktop application. The report's blocked/partial states are part of the contract, not proof that the flow passed. [M1,M4]

## 2. QA.tech: goal-directed crawl → knowledge/feature graph → draft tests

### Inputs and collection mechanism

**Documented:** ask chat to crawl a named area, or use `/crawl`. The assistant selects the page closest to that goal rather than always restarting at the project URL. It allocates a deeper exploration budget to a targeted request than a broad one because each extra depth multiplies possible pages. The goal filters which links/buttons are worth following. A successful login test supplies saved browser state; without one, the assistant offers to create and run it first. Crawling remains inside project-allowed domains. [Q1]

Each iteration exposes **screenshot, source action, depth from start, discovered links/buttons/forms, and intent relevance score** (0–40% low, 41–70% moderate, 71–100% high). The Coverage map shows what has been found, last crawl time and mapped domains; session history and graph reset are accessible. If exploration misses the target, the assistant can go deeper or restart closer instead of blindly repeating it. [Q1]

The knowledge graph represents pages and previously taken interactions. The feature API describes **LLM-clustered groupings of related UI actions discovered during crawling**, with stable feature ID, name, description and action count. That is stronger evidence than a marketing use of “graph,” but it does not reveal proprietary graph storage, frontier selection or clustering prompts. [Q2–Q3]

### How requirements become candidates

Chat can use natural-language goals, linked Jira/Linear tickets and PRs, uploaded PDFs/images/text/specifications, the project summary, and semantic retrieval across Library, Memories and site/feature graph. Persistent documentation URLs are crawled/indexed; uploaded chat files remain conversation-local, not automatically shared project knowledge. Assistant Rules shape proposal creation; execution Agent Rules are a separate context channel. [Q4–Q5]

A journey should map to one focused test. The **goal** specifies actions; the **expected result** specifies observable validations. Chat proposals can be refined/discarded before **Add Selected Tests**. Creating a test then triggers an initial execution to generate concrete steps; review shows editable goal/expected result/steps beside the actual execution trace. **Save & Run** validates corrections. Existing accessible features are required: a requirement for a nonexistent page makes the agent search unsuccessfully or report that it cannot complete the task. [Q5]

### Review, activation and persisted artifacts

New tests normally start **Draft**, excluded from plans/multi-test suite runs until activation, but runnable directly for review. Chat approval saves a test as Draft unless activation was explicitly requested; onboarding is an exception. API/MCP creation also starts a draft and burn-in run. “Add Selected Tests” and “Activate” therefore represent different decisions. [Q6]

Every content save creates an immutable revision containing goal, expected result, steps, configs, start path, agent/device and owner. Activation/archive state is separate from revision history and from pass/fail execution status. Scenarios are organizational folders, not a discovery algorithm. Definitions/steps and attached references can be exported through API/CLI; this export is not an importable round-trip format. [Q6,Q9]

### PR changes and incremental generation

PR review reads description/diff/linked-ticket context, classifies user-facing changes, finds relevant existing coverage, assesses blast radius/flow centrality/residual gaps, creates **gap-only** tests/dependencies, runs them on the preview or post-merge deployed target, and posts evidence-backed results. Its depth depends on risk, not only diff size. Semantic matching/deduplication is documented; this is both selection and generation, not selection alone. [Q7]

On GitHub later commits continue the same conversation; generated PR tests may be updated or dropped as the change evolves. The separate **post-merge agent** can promote only this PR review's main candidates that remain drafts and were not last seen failing. It checks equivalent existing coverage and rejects PR-specific hard-coded data before activation; promotion activates dependencies and adds `regression`/`auto-added` labels. The prompt controls what maintenance occurs, and plan additions need the prompt to request them. New GitHub integrations default this agent on; existing integrations keep it off until enabled. [Q8]

**Public-doc inconsistency:** the PR overview says generated tests stay in the suite with `ephemeral` labels and includes a “persistent test suite” summary, while the dedicated draft lifecycle page says PR tests are drafts kept out of the ordinary test list until post-merge promotion. Use the explicit lifecycle/promotion documentation rather than promising universal immediate regression activation. The GitHub promotion page also says durable structured originating-PR provenance and per-plan opt-in are planned, even though the export API can return attached references. Do not assume every promoted test has that durable link. [Q6–Q9]

### Authentication, safety and limitations

Authentication depends on provided accounts/configs and successful login-state reuse; domain allowlisting constrains crawl reach. Configs, not knowledge notes, should hold credentials. Knowledge at creation time is not automatically all reloaded at runtime: graph/semantic retrieval guides creation; execution uses authored steps and explicitly attached/scoped context. [Q1,Q4]

Crawl results can be refreshed for changed features/navigation, and summaries refreshed from latest analysis, but exact automatic recrawl scheduling, stale-node invalidation and discovery-diff merge rules are **not established**. QA.tech explicitly says PR-created data is **not automatically deleted**: supply cleanup tests/API calls or rules, or use disposable previews. Bot/network access, missing login and inaccessible pages can block exploration. No passive production-session ingestion mechanism is established by these sources. [Q1,Q4,Q7]

## 3. QA Wolf: coverage mapping → AAA outlines → deterministic flows

### Operational discovery modes

**Documented Coverage Mapping:** the agent opens a real browser, navigates to the application and explores using computer-use models. It identifies workflows and writes plain-English **Arrange-Act-Assert** outlines organized by feature/product area. Three modes are documented: autonomous exploration; guidance from existing CSV/JSON/Markdown/plain-text/YAML test plans (replicate supplied cases and recommend additions); and a person taking control to demonstrate a flow while the agent watches. Coverage depends on complexity and account access: a Member may expose fewer flows than an Admin. [W1]

This is direct evidence of candidate discovery before executable test creation. The public documentation does not expose the mapping schema, traversal budget, exact coverage scoring or completeness criterion. Former public `/mapping-ai` and `/automation-ai` product URLs currently redirect to `/agents`; use the operational **Coverage Mapping** and **Test Automation** docs, not stale search snippets, for mechanisms. A redirect is not evidence that mapping itself was deprecated. [W1–W2,W8]

### Prompts, requirements and browser interaction

Autonomous authoring needs starting URL/login, intended actions, expected result and explicit assertions. The docs warn that the agent **will not always infer what matters**. Linked product documentation can guide setup it cannot discover from the UI. Before creating a flow it searches existing workspace flows and reuses overlapping parts. The flow's AAA header is the specification, defining how far checks must go (for example, persistence after reload versus changed access for another role). Guided creation lets a person expose modals/downloads and target UI containers while working with the agent. [W2]

The September 2026 Automation AI release describes walking the flow manually, writing Playwright, then repeatedly running/fixing it until a passing test is ready for the suite. A deployed PR preview plus a request to test its new feature is another creation entry point. [W3]

**Recording (October 2026):** press record in chat and interact with the live browser. The agent reuses or creates authentication/data helpers, collapses typing into one step per field, removes interaction noise and can add implied checks. It may reword/reorder/remove recorded steps, but should not invent unobserved actions. **Create flow** first replays the actions in a clean browser; a failed replay requires correction/re-recording/fixing/dropping the step. After replay passes it writes page-object-based code reusing existing objects. The release explicitly limits recording to web apps; do not generalize it to passive production telemetry or all mobile capture. [W4]

### Persistence, review and activation

Artifacts include the coverage map/AAA outlines and executable Playwright flows for web or Appium for supported native targets. Flows/helpers/skills live in the workspace flow repository, which can be cloned, edited and pushed with Git when workspace access is enabled. This is repository-backed test code, not a screenshot-only report. [W1–W2,W6]

Review is **not a universal mandatory manual gate**. Autonomous authoring docs say to review the finished flow, but the current GitHub comment integration explicitly says a requested flow is complete only when passing **and active**, and the agent runs and activates it itself. It reads the PR title, description, changed files and earlier thread comments. It chooses the thread's environment once (matching ephemeral preview, latest deployment or default), and does not switch if a newer environment appears later. Only authorized repository users may request work. It does not write application-repository code or run the PR's code; flows execute against the chosen deployed environment. [W2,W5]

### Incremental work, authentication/safety and limits

Coverage Mapping says it explores **only when prompted**, recommending as often as each sprint. Users can ask it to explore changes and update affected coverage. Current loops additionally support scheduled/event-driven **Run AI** prompts (for example a weekly UX exploration); that is not evidence of an implicit continuously updated full-app crawl graph. Ordinary smart-smoke/PR loops selecting existing flows should not be counted as new-scenario discovery. [W1,W7]

Provide sufficient-permission test accounts, stable flags and scriptable setup/cleanup. Environment docs recommend dedicated staging/test environments, unique credentials/run data and separate tenants to prevent collisions. Each execution container behaves like a separate user, not a separate backend. User prompts need meaningful expected outcomes; merely observing an action can miss business semantics. A universal discovery-specific destructive-action filter, production-session collector, stale-candidate pruning algorithm and public candidate lifecycle schema are **not established**. [W2,W9]

## 4. mabl: context-assisted authoring plus explicit exploration and assertion gaps

### Current names and authoring inputs

**Name correction:** current docs call the feature **agentic test authoring**, formerly **Test Creation Agent** and **GenAI Test Creation**. This is a rename, not evidence that generation was removed. [A1–A2]

A natural-language prompt can be augmented by up to three existing tests, requirements/acceptance criteria/test-data files, expected-result screenshots, and connected TestRail/Xray/Zephyr/Azure Boards/Jira items. The agent uses the item's description/steps/acceptance criteria as the specification, then searches workspace application summaries, tests, flows and snippets. Relevant prior-run screenshots help plan the new test. [A1]

It produces editable high-level test information (application, environment, URL, credentials, branch, etc.) and an outline with implementation notes, tasks, suggested task validations, candidate flows/snippets with preferred/secondary confidence, and reference screenshots. Follow-up chat refines this **before** generation. Unused standalone flows are not considered when importing relevant flows. [A1]

### Live exploration and candidate-to-authoring handoff

The current CLI reference explicitly documents **`mabl tests explore`**: explore around a change or carry out a task and report findings, with “Nothing is saved.” Inputs include change description/specification, task, optional completed impact-analysis session, up to five change references such as PR URLs, application, starting URL, environment and credentials. Local mode can reach localhost/VPN applications; cloud mode requires workspace availability. A JSON report can be written explicitly. Task scope controls permissible actions: payment or message-sending must be allowed by the task. [A3]

The same reference documents **`mabl agent authoring initiate --exploration-session ... --work-item ...`**. The work-item ID identifies a proposed test or reusable flow; the server writes its plan, chooses create/edit and starts authoring using the exploration's trained finds. Existing newly authored flows from that exploration can be passed as dependencies. Therefore “Nothing is saved” should not be read as proof that no session/report context exists; the defensible boundary is that exploration does **not automatically save executable tests**. Public detail about candidate-report schema, traversal budget and cross-exploration deduplication remains limited. [A3]

### Build, assertions, review and persisted artifacts

After outline review, **Generate** builds in the cloud (up to ten concurrent sessions) or **Generate against local app** uses the Desktop App headlessly. The agent runs steps as it builds and reworks failures before saving. Native mabl browser tests support Trainer step types, not just textual outlines. Assertions prefer HTML element checks for execution speed/cost; visual assertions cover visual content, multi-element conditions, absence and other complex validations. Prompts/instructions can override assertion strategy. [A1–A2]

Test **objectives** are saved with each test version alongside steps. An objective check compares active steps with named intent and reports meets/doesn't meet/not checked; it is not proof of runtime correctness or coverage of unnamed expectations. Agent authoring/editing checks the objective before completion; step edits should be repaired or objective changes approved rather than silently redefining intent. [A5]

There is no universal draft/activation gate established for every generated test: the UI's reviewed outline precedes generation, while CLI local authoring defaults to saving work even on failure or termination unless auto-save is disabled. Workspace guardrails allow/ask/block agent actions, with default approval for deleting test configuration and changing/removing objectives. Rules cover mabl agents and connected MCP/API agents, but **not local CLI test authoring with the user's own sign-in**. Review and permissions must be considered by entry point. [A1,A3,A7]

### PR changes, Knowledge Graph and incremental discovery

TIA reads code changes, maps affected existing tests and reports coverage gaps. Gap generation is explicitly **opt-in**: accepting the handoff starts conversational planning and authoring. Follow-up commits are re-analyzed, and carried-over results are distinguished from current-commit results. Selection alone is not generation. Coding-agent authoring also supports asking for tests for each affected page in parallel. [A4,A8]

The current **Knowledge Graph** is early access. It separates features/workflows/pages **checked by assertions** from those only passed through. It is initially built from cloud tests run during the previous 60 days, reading steps/assertions/flows, then updated as tests run. Users can filter “Not checked,” inspect traversing tests and ask the agent to add coverage. **Untouched application areas do not appear at all.** This is valuable assertion-gap discovery within known paths, not autonomous full-site coverage measurement or production-user session mining. [A6]

### Authentication, limits and safety

Tests select stored credentials and optional HTTP basic-auth credentials/auto-login; application/environment/plan determine starting URLs and can supply credentials. Local authoring/exploration addresses network access, not automatic permission to mutate shared data. TIA distinguishes read-only/self-cleaning runs from shared writes that require approval; that is a TIA workflow safeguard, not proof of a global exploration sandbox. [A3,A8–A9]

Browser generation is substantially more complete than mobile: mobile authoring produces Trainer tasks, visual assertions and existing flows, but does **not record interaction steps**; people must build tasks and validate assertions. API generation needs intent/API information and has explicit omissions, including snippets and OAuth 1.0/2.0 auth generation. Do not attribute full browser autonomy to these modes. No passive production-session-to-scenario collector or automatic exhaustive rediscovery schedule is established. [A2]

## 5. Checksum: code/live evidence/recordings → reviewed Playwright PRs

### Current concrete mechanism versus older session-based positioning

**First-party engineering description (September 2026):** up to three evidence sources may be used alone or together: source code, live app exploration, and a customer's recorded walkthrough. Source analysis finds routes, forms, CRUD/business workflows, roles and API endpoints, then compares existing coverage for gaps. Without source access, live exploration drives the running app, including opening list records to reach detail pages, tabs and secondary actions. This is genuine candidate discovery beyond executing known tests. [C1]

A supplied recording is primary truth for that journey: reproduce it exactly, split it by distinct goals, or use it as a scoped seed for nearby flows. It should not be silently reordered or expanded. Independent discovery of undemonstrated flows comes from code/live exploration, not an unconstrained interpretation of the recording. [C1]

**Earlier first-party architecture account:** customers integrate a JavaScript SDK into HTML to collect anonymized usage patterns. Models detect happy paths and edge cases from real usage, execute flows in a live environment, generate Playwright/Cypress code, and maintain tests. It describes a central LLM orchestrating specialized models/heuristics, reducing next-action options to candidates and using classifier confidence to escalate harder decisions. This is documentary evidence for a usage/session-derived discovery approach, but not a verified description of every current deployment. [C2]

**Do not collapse these into one mandatory pipeline:** today's detailed generation article makes recordings optional and supports code/live exploration; the older SDK article describes usage collection/model training. The reviewed sources do not declare the older SDK formally deprecated, nor establish its current required/optional status, sampling policy, session storage schema, clustering thresholds, anonymization implementation, or frequency-to-priority formula. Do not claim Checksum necessarily requires production recording before it can discover tests. [C1–C2]

### Prompts, PRs, requirements and browser capture

Current E2E product material describes web chat (“describe what you want tested”) and IDE `/checksum detect tests`, with tests presented as PRs for review. It claims critical-journey detection from app structure/recent code changes. This is a product workflow description, not a complete public CLI/API specification. [C3]

The August 2026 Continuous Quality Loop release says GitHub/CI integrations generate and maintain tests when a PR opens; the flow also runs on demand in the web app or through MCP. A Chrome extension captures sessions and starts generation from the browser. This is **deliberate engineer capture**, not enough evidence for automatic passive ingestion of every production session. Exact configuration, permissions and PR-to-scenario prioritization rules are not provided in the release. [C4]

Broader/ambiguous requirements trigger an explicit planning stage covering involved files/utilities, role, API setup and intended assertion proof. Bounded requests plan inline. The precise set of supported requirements-upload formats and a user-editable candidate-list lifecycle are **not established** in these public descriptions. [C1]

### Generated artifacts, review, activation and safety

The engineering account describes a sequence: **implement** actual Playwright grounded in evidence; **independently review** assertion strength, selectors, isolation and story fidelity; **normalize** execution format; **verify** startup, authentication, selectors, assertions and correspondence with the story. Real application bugs should remain visible instead of weakening checks to obtain green results. [C1]

Setup may reuse existing APIs for authentication/fixtures, while the journey itself remains grounded in observed or source-supported actions. Locator preference is test IDs, accessible roles/labels, stable text, then CSS; positional/deep paths used to evade ambiguity are discouraged. These are vendor-described engineering practices, not independently proven implementation invariants. [C1]

Every delivered test is standard customer-owned Playwright through a reviewable PR. Humans can inspect/edit/merge it; recurring execution depends on the customer's suite/CI integration rather than a documented native “Activate candidate” button. Results-as-a-Service separately says a seasoned team provides senior verification. Distinguish this human service claim from the engineering article's independent **agent** review. [C1,C3,C5]

Existing data setup can be reused; product material claims auth/multi-step/conditional logic is held in an application graph and generated tests include setup/teardown. Detailed credential vault rules, crawl-domain constraints, destructive-action approvals and production-write policy are **not established**. “Anonymized usage patterns” alone does not establish how secrets or PII are stripped. [C2–C3]

### Incremental rediscovery and limitations

Current product/releases claim continuous gap detection as code changes and automatic test generation/maintenance on PRs. The engineering article substantiates comparison with existing coverage and separately reviewed repair PRs. It does not disclose graph invalidation/versioning, candidate identity/deduplication, promotion thresholds, exhaustive coverage guarantees or recrawl scheduling. Test healing is not itself discovery of a new business scenario. [C1,C3–C4]

The separate June 2026 **API Agent** release starts from specs or captured traffic without requiring a repository connection, generates stateful multi-step **PyTest** journeys with runtime IDs/tokens and error cases, and proposes updates through reviewable sessions as endpoints/schemas change. Do not confuse its outputs/input requirements with E2E Playwright or the older Cypress description. This is a release-level mechanism, not a complete operational setup guide. [C6]

## Implications for QASCADE's Scenario Discovery design

These are **design inferences**, not claims about current QASCADE implementation:

1. **Make discovery an evidence-producing exploration job.** A URL/brief should lead to observed pages, actions, roles and transitions, not just plausible titles. Record entry point, observed route, authenticated role, action provenance, intended outcome, evidence and blocked/unexplored areas. QA.tech's crawl trace and Mo's coverage gaps provide concrete precedents. [Q1,M4]
2. **Keep four artifact boundaries:** observation/map → proposed case/assertions → executable definition → active regression membership. QA.tech explicitly separates saved drafts from activation; Mo requires a separate regression-authoring step. QA Wolf demonstrates that automatic activation is a deliberate channel policy, not a universal industry rule. [Q5–Q6,M5,W5]
3. **Treat assertion discovery as distinct from path discovery.** A journey that reaches checkout may never verify discount correctness. mabl's checked-versus-traversed graph and versioned objectives are particularly useful precedents. Requirements/user-specified expected behavior must outrank “the current screen looks successful.” [A5–A6,W2]
4. **Persist discovery provenance and review decisions.** Keep links to prompt/spec/PR/recording, observed steps, confidence/coverage status and authored revision. Do not assume a vendor marketing graph means complete source-code coverage or exhaustive business understanding. QA.tech's documented provenance limitation is a reminder to define this explicitly. [Q8–Q9]
5. **Scope rediscovery to a change or a gap, but retain unexplored state.** Goal-directed recrawls, PR gap-only creation and existing-coverage reuse reduce redundant work. An empty candidate list must distinguish “no observed gaps” from authentication/network/budget exhaustion. [Q1,Q7,M4,A6,A8]
6. **Separate safety policy from natural-language guidance.** Allowed domains, credentials by role, disposable data, cleanup, side-effect authorization and review/activation policy need explicit controls. A prompt saying “do not pay” is useful intent, not evidence of a comprehensive technical guarantee. [M2–M3,Q1,Q7,W9,A3,A7]
7. **Do not conflate three recording sources:** real-user telemetry (Checksum's earlier SDK account), intentional demonstration (QA Wolf recording/Checksum Chrome capture), and the agent's evidence replay (Mo). Their consent, privacy, representativeness and promotion requirements differ. [C2,C4,W4,M4]

## Exact official sources

### Momentic

- **M1:** [How Mo works](https://momentic.ai/docs/mo) — targets, context, agent roles, reproduction, parallel-account risks and limits.
- **M2:** [Write a brief](https://momentic.ai/docs/mo/brief.md) — scope, expected behavior, prohibited actions, specs, diff-window and PR inputs.
- **M3:** [Session settings](https://momentic.ai/docs/mo/session-settings.md) — environments, test users, shared auth state, setup/teardown.
- **M4:** [Session reports](https://momentic.ai/docs/mo/reports.md) — observed test-case fields/status, coverage gaps, exports and evidence privacy.
- **M5:** [Turn bugs into regression tests](https://momentic.ai/docs/mo/regression-tests.md) — explicit Coder promotion, draft PR/files, review and CI inclusion.
- **M6:** [Cloud deprecation](https://momentic.ai/docs/get-started/cloud-deprecation.md) — current CLI-first authoring, deprecated Copilot/cloud editor/queues, Mo exception.
- **M7:** [Bot protection](https://momentic.ai/docs/mo/bot-protection.md) — MFA/browser state, dedicated accounts, evidence exposure, access blockers.
- **M8:** [Run a session](https://momentic.ai/docs/mo/sessions.md) — steering, schedules creating new sessions, persisted session history.

### QA.tech

- **Q1:** [Crawling Sessions](https://docs.qa.tech/core-concepts/crawling.md) — goal-directed start/depth/auth/domains, iteration evidence, targeted recrawls.
- **Q2:** [Knowledge Graph](https://docs.qa.tech/core-concepts/knowledge-graph.md) — page/action graph and user-visible collection scope.
- **Q3:** [List features](https://docs.qa.tech/api-reference/features/list-features.md) — LLM clustering of crawl actions and feature identifier/count fields.
- **Q4:** [Knowledge](https://docs.qa.tech/core-concepts/knowledge.md) — semantic retrieval, summary, memories, project/chat scope and creation/runtime separation.
- **Q5:** [Creating Tests](https://docs.qa.tech/best-practices/creating-tests.md) — proposal review, Add Selected Tests, initial execution/steps and activation.
- **Q6:** [Test drafts and revisions](https://docs.qa.tech/core-concepts/test-drafts.md) — exact lifecycle, exceptions, PR drafts and immutable revisions.
- **Q7:** [PR Testing](https://docs.qa.tech/pr-testing/overview.md) — selection versus gap generation, risk, semantic deduplication, cleanup; includes noted lifecycle inconsistency.
- **Q8:** [GitHub pull request testing](https://docs.qa.tech/pr-testing/github.md#post-merge-agent) — promotion eligibility, labels, defaults, candidate/data deduplication and provenance limits.
- **Q9:** [Exporting Test Cases](https://docs.qa.tech/api-reference/exporting-test-cases.md) — definitions, optional steps/references and no round-trip import.

### QA Wolf

- **W1:** [Coverage Mapping](https://docs.qawolf.com/product-mapping.md) — three exploration modes, AAA outlines and prompted rediscovery.
- **W2:** [Test Automation](https://docs.qawolf.com/test-automation.md) — autonomous/guided authoring, explicit assertions, linked documentation and flow reuse.
- **W3:** [Automation AI release, September 8, 2026](https://www.qawolf.com/changelog/automation-ai) — observed flow → Playwright → iterative validation; PR-preview entry point.
- **W4:** [Test recording release, October 28, 2026](https://www.qawolf.com/changelog/test-recording) — deliberate recording, normalization, clean replay and web-only scope; also present in the [current changelog](https://www.qawolf.com/changelog).
- **W5:** [Ask the agent in GitHub pull requests](https://docs.qawolf.com/github-pull-requests.md) — request context/access, environment binding and automatic pass-to-active behavior.
- **W6:** [Clone your workspace with Git](https://docs.qawolf.com/clone-with-git.md) — persisted flow/helper/skill repository and branch effects.
- **W7:** [Loops](https://docs.qawolf.com/loops/overview.md) — scheduled/event-driven Run AI tasks versus running selected flows.
- **W8:** [Current agents page](https://www.qawolf.com/agents) — destination observed for old [Mapping AI](https://www.qawolf.com/mapping-ai) and [Automation AI](https://www.qawolf.com/automation-ai) URLs; product positioning, not the primary operational source.
- **W9:** [Prepare environments for QA Wolf](https://docs.qawolf.com/prepare-environments-for-qa-wolf.md) — accounts, staging, collision prevention, test data/cleanup and concurrent-user risks.

### mabl

- **A1:** [Agentic test authoring for web apps](https://help.mabl.com/hc/en-us/articles/38361400751380-Agentic-test-authoring-for-web-apps) — updated November 24, 2026; current name, source context, outline/refinement, local/cloud authoring and limitations.
- **A2:** [Agentic test authoring capabilities](https://help.mabl.com/hc/en-us/articles/37947539774612-Agentic-test-authoring-capabilities) — browser assertions, mobile outline-only scope, API omissions.
- **A3:** [mabl CLI command reference](https://help.mabl.com/hc/en-us/articles/43605432188820-mabl-CLI-command-reference) — updated December 7, 2026; `tests explore`, `agent authoring initiate` work-item handoff, auto-save and command inputs.
- **A4:** [Author mabl tests from your AI coding agent](https://help.mabl.com/hc/en-us/articles/50447644532372-Author-mabl-tests-from-your-AI-coding-agent) — conversational planning, affected-page authoring and local/cloud workflow.
- **A5:** [How test objectives work](https://help.mabl.com/hc/en-us/articles/55473852136084-How-test-objectives-work) — versioned intended outcomes, scope/limitations of objective checks.
- **A6:** [Find coverage gaps with the Knowledge Graph](https://help.mabl.com/hc/en-us/articles/56433173208084-Find-coverage-gaps-with-the-Knowledge-Graph) — updated December 8, 2026; early access, 60-day cloud-test bootstrap and untouched-area limitation.
- **A7:** [Set guardrails for agents](https://help.mabl.com/hc/en-us/articles/55604327248916-Set-guardrails-for-agents) — Allow/Ask/Block, defaults, actor permissions and local-CLI exclusion.
- **A8:** [Validate code changes with test impact analysis](https://help.mabl.com/hc/en-us/articles/53552815635476-Validate-code-changes-with-test-impact-analysis-TIA) — updated December 8, 2026; opt-in authoring, follow-up commits, shared-write safety and gap reports.
- **A9:** [Creating a browser test](https://help.mabl.com/hc/en-us/articles/19078188006548-Creating-a-browser-test) — manual versus agentic creation, application/URL, credentials, plans and auto-login.

### Checksum

- **C1:** [How AI test generation works (and why you can trust it)](https://checksum.ai/blog/how-ai-test-generation-works) — September 3, 2026, first-party engineering explanation; three evidence sources, stages, selectors, review and PR delivery.
- **C2:** [Why we built a system of AI agents to automate E2E testing](https://checksum.ai/blog/why-we-built-a-system-of-ai-agents-to-automate-e2e-testing) — earlier first-party architecture account; SDK usage collection, real-user flow detection and specialized models. The fetched page does not display a reliable publication/update date; do not use search-snippet dates as authority.
- **C3:** [End-to-End Agent](https://checksum.ai/solutions/end-to-end-testing) — current product workflow for prompts, IDE detection, repository output, graph/auth/data and review; not a complete operational guide.
- **C4:** [Continuous Quality Loop launch](https://checksum.ai/press-releases/checksum-launches-the-continuous-quality-loop-verification-that-keeps-pace-with-ai-written-code) — August 4, 2026, release description of PR/CI/MCP generation and Chrome session capture.
- **C5:** [Results-as-a-Service](https://checksum.ai/results-as-a-service) — human senior verification/service delivery and repository PR ownership; claims are not independent performance evidence.
- **C6:** [API Agent launch](https://checksum.ai/press-releases/checksum-launches-the-api-agent-for-api-testing-that-goes-beyond-endpoint-checks) — June 25, 2026; spec/traffic input, stateful PyTest outputs and reviewable updates.
