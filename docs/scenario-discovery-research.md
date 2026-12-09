# Scenario Discovery: competitor findings and recommendation

Research date: 2026-12-09. Research only: official documentation and first-party engineering/product sources; no vendor accounts, trials, application changes or independent performance verification. Public workflow evidence does not reveal proprietary algorithms. Nine previously named competitors are covered; no tenth vendor was invented.

## Decision

Build **goal-directed browser exploration → evidence-linked application map → reviewable scenario candidates → fixed-assertion validation → Regression Suite promotion**.

Use QA.tech's operational crawl model, QA Wolf's coverage-map/Arrange-Act-Assert separation, mabl's distinction between traversed and asserted behavior, and Mo's exploration-to-regression boundary as the most relevant patterns. Meticulous's recording/replay system is valuable but requires a separate acquisition, privacy and deterministic-replay architecture. SeaLights and LiveCompare principally identify coverage gaps in existing instrumented/SAP ecosystems; they are not direct templates for generic browser scenario discovery.

This is a design recommendation, not a claim that QASCADE already implements it.

## What the competitors actually do

| Vendor | Documented mechanism | Output and reuse | Boundary |
| --- | --- | --- | --- |
| **QA.tech** | Goal-directed crawl chooses a close start page, scope/depth, login state and allowed domains. Iterations expose screenshots, source actions, depth and discovered interactions. Page/action knowledge and clustered features inform suggestions. | Reviewed proposals become revisioned draft tests; activation is a separate lifecycle decision. | Closest documented model for this feature. PR overview and dedicated lifecycle docs conflict; do not assume every PR test immediately becomes active regression coverage. [1–3] |
| **QA Wolf** | Agent explores the real app, reads a supplied test plan, or watches guided interaction; maps workflows into Arrange-Act-Assert outlines. | Authors and validates editable repository-backed Playwright/Appium flows. | Mapping is prompted, not implicitly continuous. GitHub-requested flows can activate automatically after passing; a mandatory manual gate is not universal. [4–5] |
| **Momentic / Mo** | Brief/specs/URL/PR context guide parallel investigators; a separate agent reproduces suspected functional bugs. | Observed cases and evidence-rich session report; explicit Write regression test creates YAML/files or a draft PR for review. | An exploration report is not automatically a reusable regression definition. Legacy Copilot is deprecated; Mo remains supported. [6–8] |
| **mabl** | Requirements and existing tests/context inform authoring. CLI exploration produces findings/proposed work items; an explicit handoff starts authoring. | Reviewed outlines, native tests/flows and versioned objectives. Knowledge Graph distinguishes asserted features from merely traversed ones. | Exploration does not automatically save executable tests. Knowledge Graph initially uses recent cloud-test activity; untouched app areas do not appear. [9–11] |
| **Checksum** | Current engineering account combines source analysis, live exploration and optional recorded walkthroughs, comparing existing coverage for gaps. | Generated Playwright undergoes independent review, normalization and runtime verification, delivered through repository PRs. | Evidence is largely first-party engineering/product material, not a complete public operational contract. Older SDK usage collection is not proof that production recording is required today. [12] |
| **Meticulous** | Acquires recorded human/agent journeys, has a bounded CLI crawler, and offers configured beta Agent swarm to fill gaps. Sessions are indexed by executed code and other edge cases. | Persistent session repository/selected set; generated sessions feed later replay coverage; explicit pinned-session promotion exists. | Default recorded-network replay primarily validates frontend differences, not live-backend correctness. Internal exploration algorithms/completeness are unknown. [13–15] |
| **Applitools Autonomous** | Sitemap URL discovery creates visual screen checks; recorded Custom Flows and current-page intent-assisted authoring create journeys. | Saved tests/baselines; a discovered screen can seed a user-authored Custom Flow. | Sitemap enumeration is not autonomous discovery of arbitrary stateful business flows. Eyes is a separate visual-validation layer. [16–17] |
| **SeaLights** | Agents/listeners correlate tests and executed methods; Test Gap Analytics compares changed code, coverage and optionally production method usage. | Method/file-level gap reports used to develop tests in existing tooling. | Coverage-gap analysis and selection of existing tests, not generation of complete browser journeys. [18] |
| **LiveCompare** | SAP changes, dependency caches and production usage identify at-risk executables; repository matching exposes hits/gaps. | Persistent human scope/test/gap decisions; requirements/execution-list handoff where supported. | SAP-specific gap triage, not a generic browser explorer or automatic author of missing UI tests. [19–20] |

## How to translate this into QASCADE

Current `lib/discovery.ts#discoverBrief` visits one initial URL, records a snapshot/screenshot, closes the browser, then generates a text brief. `lib/planner.ts` creates worker scopes and title-only pending cases. Neither persists an application-state map or reusable discovery candidates. The discovery browser does not receive credentials; mentioning an account is not authenticated exploration.

The existing browser/evidence, queue cancellation, owner checks, credential substitution and regression definitions are reusable foundations. The discovery job, bounded frontier, state/transition persistence, candidate revisions, validation links and discovery-specific promotion are new work. Existing historical-case import cannot safely stand in for these records.

### Proposed user experience

- **Start:** deployment URL, area to explore, exclusions, role/test account and finite budget. Specs, PR context and earlier tests are optional enrichment, not a requirement to paste a diff or enumerate every click.
- **Watch:** live progress and an evidence-linked map of reached UI states, executed transitions, untried actions and concrete blockers. Treat SPA states and roles separately even when URLs match.
- **Review:** proposed scenarios with preconditions, ordered actions, expected outcome, oracle source, role and linked observations. Clearly label unvisited negative/error variants as hypotheses.
- **Validate:** execute selected candidate revisions without changing their assertions. Record attempts and missing prerequisites honestly; a clean retry never erases the original failure.
- **Promote:** explicitly copy reviewed definitions into regression drafts with server-owned provenance and idempotency. Enabling scheduled/CI execution remains an explicit decision.
- **Rediscover:** explore a changed area/role again; propose additions/changes/duplicates without overwriting approved expectations or deleting tests missed by a limited crawl.

### Invariants worth copying, not vendor slogans

1. **Observed / traversed / asserted / validated are different facts.** Opening checkout does not prove discounts or persistence were tested.
2. **Observed behavior is not automatically intended behavior.** Requirements or user-approved expectations supply the oracle; a screenshot/current success state alone cannot.
3. **Progress needs a defined denominator.** Show observed-state, attempted-action and validated-assertion counts plus gaps; do not invent whole-app coverage percentages.
4. **Discovery has side effects.** Dedicated staging/test accounts, allowed domains, bounded actions and explicit mutation permissions matter. Prompt-only safety is insufficient; generic clicks or GET requests are not guaranteed read-only.
5. **Graph and candidate identity must survive rediscovery.** Preserve role, meaningful state/action/assertion differences and revision/provenance. Do not silently merge different business rules because their titles look similar.
6. **No secret leakage or ownership shortcuts.** Discovery artifacts and promotion destinations need the same owner checks as runs. Run-secret expiry and any persisted authenticated browser state need an explicit retention policy.

See [the repository-specific implementation design](scenario-discovery-design.md) for persistence boundaries, queue integration, safety rules and acceptance cases. Detailed evidence and caveats are in [agent-platform research](scenario-discovery-agents-research.md) and [coverage/session-platform research](scenario-discovery-coverage-research.md).

## Primary sources

1. QA.tech, [Crawling Sessions](https://docs.qa.tech/core-concepts/crawling).
2. QA.tech, [Knowledge Graph](https://docs.qa.tech/core-concepts/knowledge-graph) and [List features](https://docs.qa.tech/api-reference/features/list-features).
3. QA.tech, [Creating Tests](https://docs.qa.tech/best-practices/creating-tests), [Test drafts and revisions](https://docs.qa.tech/core-concepts/test-drafts), and [GitHub PR testing](https://docs.qa.tech/pr-testing/github).
4. QA Wolf, [Coverage Mapping](https://docs.qawolf.com/product-mapping) and [Test Automation](https://docs.qawolf.com/test-automation).
5. QA Wolf, [Ask the agent in GitHub pull requests](https://docs.qawolf.com/github-pull-requests).
6. Momentic, [How Mo works](https://momentic.ai/docs/mo) and [Session reports](https://momentic.ai/docs/mo/reports).
7. Momentic, [Turn bugs into regression tests](https://momentic.ai/docs/mo/regression-tests).
8. Momentic, [Cloud deprecation](https://momentic.ai/docs/get-started/cloud-deprecation).
9. mabl, [CLI command reference](https://help.mabl.com/hc/en-us/articles/43605432188820-mabl-CLI-command-reference).
10. mabl, [Find coverage gaps with the Knowledge Graph](https://help.mabl.com/hc/en-us/articles/56433173208084-Find-coverage-gaps-with-the-Knowledge-Graph).
11. mabl, [Agentic test authoring for web apps](https://help.mabl.com/hc/en-us/articles/38361400751380-Agentic-test-authoring-for-web-apps) and [How test objectives work](https://help.mabl.com/hc/en-us/articles/55473852136084-How-test-objectives-work).
12. Checksum, [How AI test generation works](https://checksum.ai/blog/how-ai-test-generation-works), first-party engineering explanation, not independent verification.
13. Meticulous, [Architecture Overview](https://app.meticulous.ai/docs/concepts/architecture-overview).
14. Meticulous, [Set up Agent swarm](https://app.meticulous.ai/docs/agents/agent-swarm).
15. Meticulous, [CLI Commands Reference](https://app.meticulous.ai/docs/reference/cli-commands) and [CLI commands for agents](https://app.meticulous.ai/docs/agents/cli-commands).
16. Applitools Autonomous, [Full Website Test](https://applitools.com/docs/autonomous/authoring-a-test/full-website-test).
17. Applitools Autonomous, [Custom Flow Test](https://applitools.com/docs/autonomous/authoring-a-test/custom-flow-test) and [Example Use Cases](https://applitools.com/docs/autonomous/getting-started/example-use-cases).
18. SeaLights, [Test Gap Analytics](https://docs.sealights.co/sup/test-gap-analytics-tga) and [Performing Test Gap Analysis](https://docs.sealights.co/sup/performing-test-gap-analysis).
19. Tricentis LiveCompare 2026.1, [Smart Impact Analysis](https://docs.tricentis.com/livecompare-2026.1/content/templates/impact%20analysis/smart_impact_analysis.htm).
20. Tricentis LiveCompare 2026.1, [Impact Analysis Results app](https://docs.tricentis.com/livecompare-2026.1/content/impact_analysis_results_app.htm).

No application code or database changes were made. No builds/tests were run: this task gathered and assessed documentation and statically inspected the repository; it did not verify vendor products or QASCADE execution at runtime.
