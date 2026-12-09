# Scenario discovery and coverage-gap research

Research date: 2026-12-09. Scope: Meticulous, Applitools Autonomous (with Eyes distinguished), SeaLights, and Tricentis LiveCompare. Official public documentation and first-party product material only; no accounts, trials, product execution, or application changes. Links below were read directly, rather than treating search summaries as evidence. LiveCompare findings use the published 2026.1 documentation.

## Definitions and evidence levels

**Scenario discovery** means finding candidate user journeys, application states, or assertions that could become tests. It is distinct from executing a supplied journey, comparing an existing visual checkpoint, or selecting existing tests after a code change. Coverage-gap analysis supplies useful test-development targets, but an uncovered method or SAP executable is not itself an executable browser journey.

- **Documented:** official documentation explains an observable input, collection mechanism, output, or workflow. This is not independent verification of effectiveness.
- **Claim only:** vendor efficacy/completeness language without a substantiated guarantee, even when embedded in documentation.
- **Not established:** the reviewed public sources do not describe the capability or proprietary detail. This does not prove its absence.
- **Inference:** our interpretation or design implication, not a vendor capability claim.

## Findings at a glance

| Product | Concrete discovery/collection mechanism | What persists / becomes reusable | Important boundary |
| --- | --- | --- | --- |
| **Meticulous** | Recorder collects real human/agent interactions, browser state, and network traffic; sessions are indexed by executed source lines and other edge cases. A CLI crawler bootstraps recordings. Opt-in beta Agent swarm explores PR builds using repository instructions. **Documented.** [M1–M6] | Session repository and continuously curated selected/golden set; agent-generated flows feed back into replay coverage; explicit CLI promotion from pinned-session runs. [M1][M3][M5] | Strongest direct journey acquisition of these four, but ordinary replay tests frontend behavior under recorded traffic, not live backend correctness. Crawl action-choice internals and exhaustive exploration guarantees are not published. [M2][M4][M6] |
| **Applitools Autonomous** | Full Website Test enumerates **sitemap URLs**, captures baseline screens, and detects URL additions/removals on subsequent runs. Custom Flow records a human walkthrough; LLM authoring expands a supplied intent using the current page. **Documented.** [A1–A5] | Saved full-site/URL-list/custom-flow tests in applications/plans; a discovered screen can seed a custom flow, with a human authoring the journey and checkpoints. [A3][A4][A6] | Sitemap screen discovery is not evidence of autonomous exploration of arbitrary multi-step business journeys. Eyes is visual validation of executed automation, not this discovery/authoring workflow. [A1][A4][A8] |
| **SeaLights** | Build scanning plus runtime agents/test listeners map executed tests to code methods; TGA compares changes and observed coverage, optionally prioritizing production-used methods. **Documented.** [S1–S5] | Application/branch/time-window gap reports and test-to-method data; humans develop tests in their existing tools. [S1–S4] | Discovers **code coverage gaps**, not browser journeys, assertions, or generated reusable UI tests. Separate TIA recommends existing tests to run. [S1][S2][S4] |
| **LiveCompare** | SAP changes + dependency graph/cache + production performance-history usage identify at-risk executables; repository searches map executable tokens to existing tests and expose hits/gaps. **Documented.** [L1–L4] | Analysis reports, shared scope/run/gap decisions, optionally repository requirements and execution lists. [L1][L3] | SAP-specific change/coverage planning; an executable without a matching repository test is not an autonomously discovered browser flow or a generated test. [L1][L3][L4] |

## 1. Meticulous

### Inputs and collection/exploration

**Documented — observed-session acquisition.** Install the recorder in the application, through a script tag or package, in chosen environments (including internal non-production environments). It captures user and agent actions and network requests/responses. The more specific network documentation identifies user events, cookies/storage/viewport, and request/response bodies as the recording; screenshots are taken at replay time. The architecture describes a repository of action sequences paired with test data/network mocks, indexed by executed source lines and other activated edge cases. This is collection of actual reached journeys, not inference from a sitemap alone. [M1][M2][M6]

**Documented — crawler.** `meticulous crawl` accepts one or more `--startUrl` values, opens a local browser, records sessions, and normally creates a cloud test run. Multiple start URLs share the browser/login but each receives a fresh page load and its own recording. Controls include a total crawl timeout and maximum session count. Output can include session IDs, start URLs, session count, unique URL count, and login-wall detection. `--skipTestRun` separates session acquisition from replay, including when the target is a cloud-inaccessible localhost application. The docs establish that crawling creates recordings; they do **not** describe its link/action ranking, form-input strategy, destructive-action policy, or search completeness. Do not assume these are the same as Agent swarm's policies. [M4]

**Documented — generated exploration, restricted availability.** Agent swarm is **beta and must be enabled per project**. A Meticulous-hosted agent opens a PR build in a recorder-instrumented browser and follows instructions covering routes, controls, expected flows, test accounts, and variants such as validation failures/feature flags. Inputs include uploaded frontend assets, containers, or preview configuration; an optional staging backend supports live interactions. The default instructions file is read from the tested repository commit; a one-run file override is possible. Automatic launch can run on the first PR commit or every PR commit; a CI command can launch explicitly. These are concrete exploration and rediscovery hooks, not merely selection of previously recorded sessions. The underlying planning/model/search algorithm remains proprietary. [M3][M4]

### Outputs, assertions, review, and promotion

**Documented.** Ordinary session acquisition produces reusable recorded journeys and coverage associations. A smaller selected/golden set is continuously curated for code/edge-case coverage. PR-specific analysis then selects relevant existing sessions; this is a **later selection step**, distinct from acquiring new sessions. Configured agents can fill gaps and feed newly generated sessions back into the repository. [M1]

Ordinary replay runs selected sessions against base and head builds and compares screenshot key frames, grouping/de-duplicating differences for human or agent review and linking them from the PR. That is a differential visual/behavioral oracle, not proof that a recorder inferred the correct business assertion from every interaction. Additional accessibility/performance/custom checks are configuration-dependent. Agent swarm exposes cases, results, steps/screenshots, setup blockers, and failure-checker information. Users review recorded flows and amend instructions when routes/states are missed. No universal human approval gate before a new flow becomes reusable is documented. [M1][M3]

**Documented explicit promotion.** The agent CLI supports `promote-sessions --testRunId=...`, optionally restricted to selected session IDs, to add sessions replayed by a pinned-session run to the selected set. It also exposes session filtering and additional coverage contribution. This is a concrete reuse/promotion primitive; the public docs do not establish a standalone editable natural-language candidate-scenario inbox or portable generated test-code export for these sessions. [M5]

### Authentication, safety, and incremental maintenance

- **Recorder:** plaintext passwords are redacted, but recordings can still contain authorization tokens and other headers; only trusted organization members should receive access. The recorder should initialize before other scripts to capture network responses reliably. [M2]
- **Crawler:** supports manual login or imported cookies/local storage (`--storageState`) for unattended/headless use. Recording begins when the browser opens, so the docs explicitly warn that login, including typed credentials, is part of the first session. Login-wall detection is heuristic: a login form at an ordinary URL such as `/` is not detected. Do not interpret password redaction as a guarantee that all authentication material is absent. [M2][M4]
- **Agent swarm:** staging credentials belong in CI secrets/environment variables, not committed instructions. Login setup is configured with the vendor; popups and many OAuth/SSO flows are unsupported, and MFA/captcha/bot checks often block login unless configured appropriately. Case browsers can be seeded with captured cookies/local storage. External hosts outside the app/backend are blocked unless allowed by project or one-run egress rules. A staging backend must be disposable because the agent can perform writes. [M3]
- **Incremental coverage:** new recordings replenish the repository; selected sessions evolve; PR launches generate further recordings. Recorded API traffic can be patched from recent matching response shapes and obsolete sessions replaced. The dedicated docs explicitly acknowledge that a donor can come from another user/application state and that a never-recorded UI state cannot be replayed. [M1][M3][M6]
- **Backend caveat:** default replay stubs traffic. Some live-backend Agent swarm flows blocked by environment setup are retried with recorded responses and can count as passing, but are labeled **mocked backend**; this validates frontend behavior, not the backend. Preserve that distinction when comparing results. [M3][M6]

**Claim only:** “exhaustive” edge-case verification, zero maintenance, and no-false-positive language are vendor efficacy claims, not independently demonstrated completeness. **Not established:** exact non-line edge-case representation, exploration termination beyond exposed bounds, universal business-assertion inference, or safe exploration of arbitrary production accounts. [M1][M4]

## 2. Applitools Autonomous — not interchangeable with Eyes

### Three different inputs/mechanisms

1. **Documented sitemap discovery:** a Full Website Test starts from the home page, a sitemap path, or a subdirectory. It uses the sitemap to list screens and takes screenshots to create baselines. Default discovery looks for `sitemap.xml` at the root or a sitemap listed in `robots.txt`; a differently located sitemap can be supplied explicitly. Subdirectory scope is derived from the root sitemap unless a separate sitemap is provided. This is not documented as following every DOM link, clicking application affordances, or autonomously discovering checkout/login paths. [A1]
2. **Documented user-supplied page inventory:** a URL List Test accepts manual URLs or file imports, including sitemap XML; it can cover specific pages across domains and is recommended where no sitemap exists. This makes selected pages into repeatable visual/loading checks, but the user supplies the coverage candidates. [A2]
3. **Documented journey authoring:** Custom Flow records actions in an interactive browser as editable English steps; the author can add text/element assertions and UI-validation screenshots. Alternatively, LLM Generated Test Steps inspect the current page and expand the author's business intent (for example, filling a form) into executable English steps. The docs say a proprietary DLM verifies/finalizes the steps. This is concrete page-context-assisted authoring, but does not establish autonomous product-wide discovery or automatic identification of every missing business assertion. [A3][A5]

### Outputs, review, and reusable-test promotion

**Documented.** Full-site output is a persistent test with page baselines for browser/device combinations, not just a transient crawl report. Later runs compare checkpoints, report visual differences and technical failures (such as HTTP errors/timeouts), and detect newly added or removed sitemap URLs. Users can exclude URLs/folders and adjust screenshot/match settings. A plan supplies schedules and rendering environments. [A1]

There is an explicit **screen-to-flow promotion path**: from a discovered screen's result, choose **Add a new test from here**. Autonomous creates a Custom Flow with that URL and associates the same application/plan; the user then records login or another journey and adds a UI-validation step before saving. This does **not** automatically convert sitemap hierarchy into a correct multi-step business journey. Custom Flow's **Create/Update** saves without running, while **Run** executes; changed test details are not automatically saved. Saved flows can also be duplicated and reused as pre-flows. [A3][A4]

Review is baseline-oriented: unresolved screens require review; accept intentional changes to update the baseline, reject unexpected differences, or adjust match/ignore settings for dynamic content. The Issues & Changes view includes added/removed screens, failures, and diffs. Initial screenshot baselines are observed appearance, not proof of intended business correctness. [A6]

### Authentication, safety, rediscovery, and limits

- **Documented setup:** full-site and URL-list tests support Basic authentication or an existing Custom Flow before each URL, for example login or accepting cookies. Basic authentication sends the encoded credential authorization with requests. The docs say an unsuccessful pre-flow can be ignored for that URL; do not assume an unsuccessful optional setup step always aborts discovery. [A1][A2]
- **Documented human controls:** include/exclude URLs/folders, choose the scope, save or edit the test, pause/stop Custom Flow execution, and control concurrency. Custom Flows can submit forms and perform real interactions. A general automatic destructive-action block, disposable-account enforcement, exploration consent policy, or comprehensive MFA/captcha handling was **not established** by these sources. [A1–A3]
- **Documented rediscovery:** each Full Website run includes newly found sitemap URLs unless their folder is excluded and reports additions/removals. The first-run URL maximum only limits the first run; subsequent runs can include all sitemap URLs. This is inventory rediscovery, not documented automatic invention of new stateful journeys or assertions. [A1]
- **Documented constraints:** no sitemap means use URL List; plan-based screen limits can require manual exclusions or splitting tests; very large/nested sitemaps can time out; custom-flow assertions require a text identifier for identified elements. Cross-device responsive affordances may require separate authored tests. User actions execute in Chrome even when screenshots are rendered for other selected browsers/devices. [A1][A3]

**Eyes distinction — documented.** Eyes' testing lifecycle starts with executing automation tests, establishes visual baselines, compares subsequent checkpoints, and lets reviewers accept/reject changes. That source does not establish journey discovery. Autonomous adds sitemap-to-test generation, no-code recordings, and intent-assisted authoring. Do not use Eyes' screenshot-comparison capability as evidence for an Autonomous exploration algorithm, or treat the product name “Autonomous” as proof of unconstrained autonomous journey exploration. [A7][A8]

**Claim only:** “complete coverage,” “no hallucinations,” “100% reproducible,” and “zero variance” exceed what the described workflow proves. **Not established:** DLM internals, a learned complete application-state graph, automatic choice of all relevant assertions, or automatic expansion of sitemap pages into unprompted business journeys. [A1][A5][A7]

## 3. SeaLights

### Inputs and concrete mechanism

**Documented.** Setup assumes an application build and runnable tests already exist. Generate an integration token, install appropriate agents/plugins, scan the build, install test listeners, and run tests. SeaLights correlates tests to methods and compares build contents. TGA then compares code changes with observed test coverage across all builds/test stages in a selected period. Coverage can include automated, manual, and exploratory test activity; this records what those executions cover, rather than turning them into browser action recordings. [S1][S3][S4][S5]

A production agent is optional: the TGA tutorial shows “Modified + Used in Production” and “Used in Production” columns only when production data is reported. The other categories include modified methods and overall untested methods. Production usage here is method/code-use evidence; it is not documented session mining into ordered user journeys. [S2]

### Outputs, review, and promotion

**Documented.** TGA reports untested method counts/percentages by application/branch and time window, then lets the user drill down through files to methods and into SCM with Code Viewer coverage overlays. Review filters include test stage and classes/files; teams prioritize code untested by all stages or a particular stage and decide what to address in an upcoming sprint. A report scheduler can align with sprints/months. The Chrome extension reviewed here is for viewing coverage in source control, not evidence of a browser journey recorder. [S2][S6]

**Documented human-led closure, not generated-test promotion.** TGA guides teams to develop tests/test plans; users revisit later sprints to see whether gaps closed or new ones appeared. The reviewed mechanism does not generate a reusable browser flow or business assertion from an untested method, and no TGA “promote candidate into executable UI test” workflow is established. Reusable tests remain in the team's testing tools; SeaLights obtains new coverage when they run. [S1–S3][S5]

**Separate TIA, not discovery.** TIA recommends existing impacted, previously failed, pinned/flagged, and new-to-execution tests. Agents scan existing builds/tests, correlate tests to methods, compare build changes, and recommend a subset; users can enable selection and schedule full runs. This is optimization of execution scope, not discovery of the missing journey that would reach an uncovered method. “New tests” in that recommendation means tests never run before, not tests authored by TIA. [S4]

### Authentication, safety, incremental behavior, and limitations

**Documented.** Integration uses generated tokens, installed agents/listeners, connected machines, and configured user permissions; irrelevant code can be scoped out of gap analysis. There is no browser-login requirement inherent in gap analysis: existing manual/automated tests handle application authentication in their normal execution environment. Repeat build scans, test executions, and scheduled/time-window reports update evidence. Production-derived categories require the optional reporting agent. [S2][S5]

**Not established:** autonomous browser crawl, credentialed journey exploration, safety policies for AI writes, replayable journey capture, automatic assertion synthesis, or automatic test-code creation by TGA. The reviewed sources do not substantiate a blanket “no sensitive data leaves the machine” claim. **Inference:** a covered method does not prove that an important business assertion was checked; conversely, an uncovered method is a concrete code target but lacks the navigation/setup/assertion needed for a browser scenario. Instrumentation, scope exclusions, selected test stage, and report period constrain the meaning of the displayed gap. [S1–S5]

**Claim only:** universal quality-risk discovery or TIA's advertised time savings/quality guarantees should not be treated as independent evidence of complete behavioral coverage. [S1][S4]

## 4. Tricentis LiveCompare

### Inputs and collection/analysis mechanism

**Documented SAP-specific mechanism.** Smart Impact accepts transports, SAP objects, or ChaRM change requests (including support-pack/custom-development changes). It combines changing objects with SAP dependencies and used objects from a Performance History system, usually production, to identify at-risk executables and impacted screens/users/roles. It searches configured test repositories for matching assets and classifies **Hits** (tests found), **Gaps** (none found), and **Known gaps** (not expected to have tests in that repository). [L1]

The inputs have explicit collection paths:

- Dependency data is maintained with object-link caches/Daily FOL; SAP Where Used indexes must be current. The docs recommend nightly maintenance and caches no older than seven days, with incremental updates supported. Express mode reads dependencies from the database; Standard mode queries SAP for missing dependencies. [L1]
- Performance history is retrieved through a LiveCompare RFC, a native SAP RFC, or imported ST03N exports. It contains usage of transactions/programs and other supported SAP object types; files can be merged with usage counts aggregated. Collection and retention are schedulable. This is SAP usage telemetry, not a recorded sequence of browser clicks or a crawl. [L2]
- **Search Test Repository** matches supplied tokens such as SAP transaction codes against test assets. It searches Tosca modules and their associated direct/reusable-block test cases, and qTest fields, among other connectors. Returned evidence includes matching terms, IDs, confidence/rank, and test URLs; cache and search-path settings control the search. Repository matches are not equivalent to measured per-test executed-code coverage. [L4]

### Outputs, review, persistence, and test-development handoff

**Documented.** Reports summarize used/impacted/most-at-risk executables, their coverage hits/gaps, changing objects, impacted screens/users, application areas, and all/covering/optimal tests. Outputs include dashboard and Excel reports. Pipelines can create test requirements for gap objects and execution lists for matched tests in connected repositories. Creating a requirement or execution list is not documented as generating the missing executable test's detailed steps/assertions. [L1]

**Documented human review with persistence.** The Impact Analysis Results app lets users inspect dependencies and decide test scope, then select tests and handle gaps. Scope decisions include In Scope/Out of Scope/Undecided; tests receive Run/Skip; gaps receive **Test** (plan to create a test), **No test** (accept absence), or **De-scope**, with justifications. Decisions save immediately, persist per analysis run, and are shared across users, rather than private per-user drafts. CSV/report exports support handoff. This is a concrete gap-triage design, but the “Test” decision is a plan, not test authoring or proof that coverage was closed. [L3]

### Authentication, safety, incremental updates, and limits

**Documented.** SAP connections use RFC Destinations associated with SAP users; users can be communication-only, with supplied roles and table-access restrictions. The security guide states that SAP data retrieval/analysis is read-only and supports secure RFC connections. Resource groups/roles restrict resources. Repository connectors use their own credentials/tokens and may require write permissions for requirements/execution creation; SAP read-only analysis must not be generalized to read-only access to every connected test repository. [L5][L6]

**Documented incremental analysis.** New change sets drive new analyses; dependency caches and performance-history data can be refreshed/scheduled. Review data is recorded by the analysis runs. These are SAP change/telemetry refreshes, not rediscovery of new browser journeys. [L1–L3]

**Documented constraints:** prerequisites include valid SAP dependency/Where Used data and repository caches. Table-content changes are not processed in identifying most-at-risk objects, even though workflow settings can include table-content changes among analyzed changes; do not conflate these two stages. Only remote-enabled changing function objects and changing classes calling web services are considered used under the documented rules. The dependency search has configurable depth. A gap is relative to the configured repositories/search scope, and a Known gap is an explicit exception, not a newly discovered test scenario. [L1][L4]

**Not established:** generic web-app crawling, autonomous login and UI exploration, extraction of complete ordered browser journeys from SAP usage counts, automatic business-assertion invention, or generation of runnable browser tests from gaps. Do not transfer capabilities of other Tricentis products into LiveCompare without direct evidence. [L1–L4]

## Implications for QASCADE (inference, not implementation work)

1. **Separate the evidence types.** Label candidates as observed journey, agent-explored journey, sitemap page, code-method gap, or SAP executable gap. These are different units; a page/method count is not a scenario-coverage percentage.
2. **Separate acquisition, validation, and promotion.** A candidate should retain origin evidence, action sequence/setup, proposed assertions, authentication context, and replay result before promotion. Meticulous demonstrates persistent recordings and explicit promotion; Autonomous demonstrates screen-to-authored-flow conversion; LiveCompare demonstrates durable gap decisions. None implies that an unexecuted candidate is already verified coverage.
3. **Make safety and oracle limits visible.** Show real versus mocked backend, writable environment, allowed hosts/scope, blocked authentication, and unreachable states. A screenshot baseline or observed successful action is not automatically the correct business requirement.
4. **Rediscover with provenance and freshness.** Preserve the sitemap revision/run, recording/build, coverage window/test stage, or SAP analysis/cache/usage interval. Avoid silently replacing a user-reviewed scenario with a new suggestion or treating an accepted gap as tested.

## Official primary sources

### Meticulous

- **M1 — Architecture Overview:** https://app.meticulous.ai/docs/concepts/architecture-overview — session repository, line/edge-case indexing, selected set, static selection, gap generation, replay/diff review.
- **M2 — Recorder installation:** https://app.meticulous.ai/docs/recorder-installation — recorder deployment, captured network material, redaction/trusted-user warning.
- **M3 — Set up Agent swarm:** https://app.meticulous.ai/docs/agents/agent-swarm — beta availability, instructions/build inputs, exploration, recorded outputs, staging writes/login, egress, mocked-backend retry labeling.
- **M4 — CLI Commands Reference, `crawl` and `ci agent-test`:** https://app.meticulous.ai/docs/reference/cli-commands — start URLs, bounds, login/storage state, JSON outputs, session acquisition versus replay.
- **M5 — CLI commands for agents:** https://app.meticulous.ai/docs/agents/cli-commands — pinned-session promotion, session selection/coverage queries, agent review interfaces.
- **M6 — Network Recording & Patching:** https://app.meticulous.ai/docs/concepts/network-recording-and-patching — exact recording contents, screenshot timing, response patching/replacement, frontend/backend boundary, never-recorded-state limitation.

### Applitools

- **A1 — Full Website Test:** https://applitools.com/docs/autonomous/authoring-a-test/full-website-test — sitemap mechanism, baselines, recurring URL changes, auth/pre-flows, exclusions, limits/troubleshooting.
- **A2 — URL List Test:** https://applitools.com/docs/autonomous/authoring-a-test/url-list-test — imported/manual inventory, saved tests/plans, auth/pre-flows.
- **A3 — Custom Flow Test:** https://applitools.com/docs/autonomous/authoring-a-test/custom-flow-test — human recording, editable steps/assertions/checkpoints, save/run distinction, execution and assertion constraints.
- **A4 — Example Use Cases:** https://applitools.com/docs/autonomous/getting-started/example-use-cases — sitemap test and explicit discovered-screen-to-custom-flow workflow.
- **A5 — LLM Generated Test Steps:** https://applitools.com/docs/autonomous/llm-assisted-test-authoring/llm-generated-test-steps — intent + current-page generation, DLM finalization claims. The Custom Flow page's two LLM subsection links are cross-labeled; this destination's own title/content is the basis for these findings.
- **A6 — Examples of Processing Results:** https://applitools.com/docs/autonomous/getting-started/examples-of-processing-results — unresolved-screen review, baseline acceptance/rejection, URL additions/removals and failures.
- **A7 — Autonomous product page:** https://applitools.com/platform/autonomous/ — scan/record/English authoring positioning and deterministic/completeness marketing claims; distinguishes use of Eyes with existing frameworks.
- **A8 — Eyes Testing Lifecycle:** https://applitools.com/docs/eyes/getting-started/applitools-workflow/testing-lifecycle — execute existing automation, establish baseline, compare/review/accept/reject.

### SeaLights

- **S1 — Test Gap Analytics:** https://docs.sealights.co/sup/test-gap-analytics-tga — changes-versus-coverage gap analysis over builds/stages/time periods.
- **S2 — Performing Test Gap Analysis:** https://docs.sealights.co/sup/performing-test-gap-analysis — production-agent-dependent categories, methods/files, review filters, scheduling, human test-development feedback loop.
- **S3 — Quality Intelligence Technology:** https://docs.sealights.co/sup/quality-intelligence-technology — collection inputs and distinct roles of TGA versus TIA.
- **S4 — Test Impact Analysis:** https://docs.sealights.co/sup/test-impact-analysis — agents/test-to-method mapping, existing-test recommendation types, selection and scheduled full runs.
- **S5 — Preparation, Configuration, and Use:** https://docs.sealights.co/sup/sealights-preparation-configuration-and-use — existing-test prerequisite, token/build scanner/listener setup, user permissions.
- **S6 — SeaLights Chrome Extension:** https://docs.sealights.co/sup/sealights-chrome-extension — Code Viewer documentation entry points; not evidence of journey recording.

These SeaLights URLs serve official content with canonicals under `https://sealightsdocs.scrollhelp.site/sup/`. A search-surfaced migrated PDF URL under `documentation.tricentis.com` returned 404 and was not used as evidence; the directly readable official documentation above supports the findings.

### Tricentis LiveCompare

- **L1 — Smart Impact Analysis:** https://docs.tricentis.com/livecompare-2026.1/content/templates/impact%20analysis/smart_impact_analysis.htm — change/dependency/usage mechanism, hits/gaps/known gaps, outputs, requirements/execution lists, caches/prerequisites and analysis constraints.
- **L2 — Retrieve performance history data:** https://docs.tricentis.com/livecompare-2026.1/content/retrieve_performance_history_data.htm — RFC/native RFC/ST03N collection, supported usage objects, scheduling and retention.
- **L3 — Impact Analysis Results app:** https://docs.tricentis.com/livecompare-2026.1/content/impact_analysis_results_app.htm — human scope/test/gap decisions, justifications, immediate/shared persistence, dependency review and exports.
- **L4 — Search Test Repository actions:** https://docs.tricentis.com/livecompare-2026.1/content/search_test_repository_actions.htm — token/module/field matching, caches/search scope, confidence and matched-asset outputs.
- **L5 — LiveCompare security:** https://docs.tricentis.com/livecompare-2026.1/content/install_guide/livecompare_security.htm — SAP read-only analysis, RFC users/roles/table restrictions, resource groups and secure RFC.
- **L6 — Create Test Repositories:** https://docs.tricentis.com/livecompare-2026.1/content/create_test_repositories.htm — connector credentials/permissions and repository integration boundaries.
