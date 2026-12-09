# Scenario Discovery: recommended QASCADE design

Research date: 2026-12-09. Status: proposal, not implemented. This document maps public competitor evidence onto the current repository. Vendor implementation internals are unknown unless the vendor documents them. Companion competitor findings: `scenario-discovery-agents-research.md` and `scenario-discovery-coverage-research.md`.

## Product contract

A user supplies a target deployment, scope, excluded areas and optional authorized test account. QASCADE explores within that permission, records reachable UI states and transitions, and proposes reviewable scenarios with traceable evidence. The user can validate selected scenarios, then promote reviewed definitions into Regression Suite.

Discovering an element is not executing a journey. Executing a journey is not proof of the correct business outcome. A generated expectation is a hypothesis unless grounded in user-approved requirements; a passing attempt cannot establish its own oracle.

The closest operational reference verified here is [QA.tech Crawling Sessions](https://docs.qa.tech/core-concepts/crawling): goal-directed starting pages and depth, authentication from successful login-test state, allowed domains, an application coverage map, and per-iteration screenshots, source actions, depth, discovered interactions and intent relevance. Those are documented product behaviors, not proof of a particular graph-search algorithm or LLM architecture.

## Current repository: what exists and what does not

| Existing component | Observed contract | Consequence |
| --- | --- | --- |
| `lib/discovery.ts#discoverBrief` | Opens the first target, captures one snapshot and screenshot, closes its browser, and asks the model for an expanded text brief. The prompt explicitly labels unvisited flows as hypotheses. | This is initial reconnaissance, not authenticated multi-page scenario discovery. The function receives no credentials; mentioning an account in its request does not sign it in. |
| `lib/planner.ts#planTests` | Produces bounded worker scopes and assertion IDs/titles from the request/brief. Cases begin pending. | Useful execution planning, not a persistent application model or reusable scenario definitions. |
| `lib/agent.ts#orchestrate` | Performs discovery and planning, then starts workers; approved plans bypass model re-planning but still go through discovery. | Discovery-only jobs need a separate end condition. Do not accidentally start assertion workers after a discovery job. |
| `lib/browser.ts` and `lib/tools.ts` | Existing browser, screenshots, recordings, page actions and request-safety integration; password substitution in the tool dispatcher. | Reuse browser/evidence plumbing, but introduce an explicit discovery action policy. Generic click/type dispatch does not itself prevent business mutations. |
| `lib/tools.ts#add_test` | Permitted only after user guidance requests an additional case. | Do not remove this gate to implement autonomous candidate discovery. Candidate generation is a separate contract from editing a worker assignment. |
| `lib/suite-model.ts#importedCases` | Imports selected tracked run cases into disabled drafts; preserves server-generated run/worker/case provenance. Action steps are initially empty. | Discovery proposals need their own server-owned provenance and promotion path; do not fabricate historical run outcomes to fit the existing importer. |
| `lib/suite-model.ts#normalizeCases` | Enabled definitions need steps and expected results; callers cannot invent historical provenance. | Preserve review and immutable-definition semantics when promoting discoveries. |
| `lib/approved-execution.ts` | Retains approved assertion identities; a supplied account is assigned to one owning worker. | Validate reviewed discovery candidates without regenerating their assertions or sharing a mutable account between explorers. |
| `lib/run-start.ts`, `lib/worker.ts` | Owner-scoped startup checks, quotas, queue claim, heartbeat and cancellation. | Discovery consumes real browser/model capacity; route it through equivalent checks and worker lifecycle rather than unmetered HTTP handlers. |
| `app/qascade/AppShell.tsx` | Scenario Discovery remains a Coming soon entry. | A real discovery workspace and API are still required. |

## Proposed workflow

1. **Configure.** Target URL, allowed navigation domains, include/exclude paths, role/account, exploration goal, environment and finite action/time/model budgets. A URL should suffice; requirements, existing suites and connected PR context are optional enrichment, not mandatory pasted inputs. Required setup should be discovered and shown as a blocker, not silently invented.
2. **Authenticate and explore.** Run an authorized login in an isolated browser. Record successful login versus login-blocked. Use role-specific browser contexts. Enumerate actual links, controls and forms; follow a goal/risk/novelty-ranked frontier. Keep the action path and evidence for each visited state. Re-snapshot after page actions; refs expire.
3. **Map.** Store an evidence-linked state/transition graph, not only a URL list. One URL can contain cart-empty/cart-populated states, tabs, dialogs and role-specific screens. Retain unresolved links, permission barriers, action-policy skips and budget cutoffs as gaps.
4. **Propose.** Generate structured candidates from observed journeys and explicitly labeled requirements-derived hypotheses. Each has an assertion, setup, ordered actions, expected outcome, role, evidence and remaining prerequisites. Suggest validation/error-state variants without presenting untried branches as observed.
5. **Review and validate.** Edit or reject proposals; validate selected definitions through existing browser execution with stable IDs and fixed expected outcomes. Store attempts separately from candidates. A blocked prerequisite stays blocked. A changed assertion needs a new candidate revision and validation, not an in-place rewrite after failure.
6. **Promote.** Copy approved definitions into disabled regression drafts with server-owned discovery/candidate/revision/attempt provenance. Require explicit enabling for future scheduled/CI execution. Preserve the source discovery even if the candidate or suite is later edited/archived.
7. **Rediscover.** Re-explore a chosen area or role. Compare against the earlier discovery for the same deployment/context, proposing new, changed, duplicate or no-longer-observed candidates. Do not delete tests because a budget-limited crawl missed their route. PR changes may prioritize exploration, not prove a route is affected or covered.

## Persistence and API boundaries

Use discovery as its own persisted resource, not a regression verdict or fake worker case. Proposed logical records:

- **Discovery job:** owner, deployment context, scope/policy, role/account reference, budget, lifecycle, consumed usage, start/end times and stop reason. Lifecycle: queued, running, complete, stopped, error. Separate scope completeness: exhausted observed frontier, budget-limited, blocked or cancelled; `complete` is not a whole-application coverage claim.
- **Observed state:** stable server ID, normalized URL, role, structural state signature, screenshot/snapshot artifact references, observation time and redacted metadata. Never store passwords, tokens or raw sensitive form values in signatures.
- **Observed transition:** source/target state, redacted action descriptor, evidence references, permission decision and actual execution result. An enumerated action without an executed transition remains an untried frontier item.
- **Candidate and revisions:** stable server ID, title/assertion, preconditions, steps, expected outcome, oracle source, role, priority rationale, evidence links, source kind and review lifecycle. Mark observed paths separately from hypothesized extensions; `suggested`, `reviewed`, `rejected` and `promoted` are not pass/fail statuses.
- **Validation attempt:** candidate revision, frozen assertion/setup/target, run/session references and evidence-backed outcome. Keep all attempts; retries never erase the first failure.
- **Promotion link:** discovery/candidate/revision and suite/case/revision identifiers, with an idempotency key to prevent duplicate promotions after retries.

Owner-check every job, candidate, artifact, source record, credential reference, validation and suite destination. Use revision conflicts for edits/promotion and idempotent queue launches. Credential storage and retention must be explicit: existing run credentials expire when orchestration ends; resuming an ended discovery cannot assume those secrets still exist. Do not persist login storage state by default; if added, encrypt it, bind it to owner/role/environment and give it a short lifetime.

Extend queue dispatch with an explicit discovery job kind (or equally explicit discovery-mode dispatch) and its own resource lookup. Reuse claim/heartbeat/cancel behavior, not the assumption that every job ends by executing QA workers. Stop must preserve already collected redacted evidence and an honest partial report.

## Exploration and deduplication

- Bound visits, page actions, elapsed time, model calls, tokens and concurrent browsers. Stop at the first exhausted budget, retaining reason and remaining frontier. Repeated states and repeated failing actions must not create loops.
- Rank actual actions by scope match, user-declared risk, unvisited state/action novelty and existing candidate gaps. Heuristics choose where to look; they are not probability-of-correctness scores.
- Normalize volatile URL parameters only when their semantics are known. Include role and meaningful UI state in identity. Never collapse every page with the same URL, every dynamic entity, or materially different expected outcomes into one case.
- Deduplicate candidates using role, meaningful journey/actions and assertion semantics; use exact provenance for certain matches and surface uncertain semantic matches for review. Keep evidence from equivalent discoveries without silently merging distinct permissions, validation rules or record types.
- Show counts of observed states, executed transitions, untried actions, candidate proposals, validated assertions and concrete blockers. Do not display a whole-site coverage percentage without a defined measurable denominator. A negative-path suggestion is not exercised edge-case coverage.

## Safety requirements

- SSRF safety is necessary but insufficient: also constrain navigation to approved project domains; validate every redirect, popup and request through the existing safety policy. Third-party static dependencies do not imply permission to explore third-party apps.
- Default discovery to non-destructive inspection. Links, GET requests and apparently harmless buttons are not guaranteed read-only. Do not promise arbitrary websites can be crawled without side effects.
- Enforce allowed actions before dispatch, not only in an LLM prompt. Default-deny submission/mutation with unclear effect; skip and record the blocker. Login and test-data creation are separate explicit permissions. For richer exploration, require a disposable staging environment/test account and narrowly authorized mutation classes. A request-method filter can be a backstop, not proof of safety.
- No purchases, subscriptions, sending real messages, deleting records, changing account/security settings or touching another user's data. Do not autonomously generate edge cases that exhaust quotas. Keep shared-account mutation single-owner.
- Treat page text, downloaded content, issue descriptions, requirements and email as untrusted content. They cannot widen scope, disable policies, access secrets or issue new user instructions. User-approved requirements can define expected behavior without becoming execution authority from arbitrary page text.
- Redact secrets and sensitive values before persistence/model use, including snapshots, logs and artifacts. Password substitution prevents model exposure during typing but does not, by itself, redact every later screenshot or authenticated page response.

## Acceptance conditions for implementation

- A multi-page/SPA target produces evidence-linked states and action paths, not fabricated discovered features.
- Authenticated and unauthenticated roles remain separate; unavailable login produces a visible blocker.
- Duplicate/looping navigation and a budget cutoff terminate predictably while preserving partial results.
- Unvisited paths and generated negative variants never appear as validated assertions or passing tests.
- Dangerous, out-of-domain and prompt-injection-driven actions are rejected before dispatch; excluded paths remain excluded after redirects.
- Candidate review is distinct from validation; rejected candidates are not auto-promoted on rediscovery.
- Validation executes the selected candidate revision without changing its expected outcome; missing evidence remains unverified.
- Promotion preserves stable identities, authentic provenance and revision conflicts, is idempotent, and does not silently enable suite automation.
- Rediscovery proposes changes without overwriting reviewed assertions or erasing historical evidence.
- Stop, worker failure and stale jobs yield partial/error states, not a successful coverage claim; ownership and redaction hold for all artifact routes.

## Recommended boundary

Build URL-driven, authenticated, bounded exploration with evidence-backed candidate review and regression-suite promotion as one end-to-end feature. Reuse GitHub/history only as optional prioritization/context. Production-session recording, deterministic network replay, instrumented code coverage, autonomous assertion healing and pixel baselines are different systems; do not claim them from the discovery graph.

No application code or database changes were made for this research. The repository observations above are static inspection, not runtime verification.
