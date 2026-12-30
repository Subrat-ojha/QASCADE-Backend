# QA skills: evidence and recommendations for Qascade

Research date: 2026-12-29. Scope: upstream skill files and licenses, the ISTQB® Foundation Level syllabus and the local QA Lab roles. This is a source review, not a benchmark or a certification assessment.

**Recommendation:** use the skills to help the planner choose *what to test and why*. Judge a worker by the outcome it observed against a stated expectation. A technique label, a detailed plan and a second model agreeing with the first are not execution evidence.

## What the sources support

| Primary source | Practice worth reusing | Adaptation for Qascade |
| --- | --- | --- |
| aks-builds: [Test Strategy](https://github.com/aks-builds/quality-skills/blob/main/skills/test-strategy/SKILL.md) and [Test Design Techniques](https://github.com/aks-builds/quality-skills/blob/main/skills/test-design-techniques/SKILL.md) | Ask about risk, scope and constraints. Choose representative inputs by expected behavior, boundaries for ordered values, decision rules for conditional outcomes and transitions for workflows. | Use the run brief and saved knowledge instead of an editor context file. Record concrete inputs, expected observable outcomes and their source. Do not claim pairwise coverage without checking every feasible pair, or property-based testing from a few browser examples. |
| kensa-ide: [Exploratory Testing](https://github.com/kensa-ide/QA_agents/blob/main/dist/claude/base/skills/exploratory-testing/SKILL.md) | Give each exploration one objective, constraints and an action budget. Record observations, unanswered questions and useful follow-ups during the session. | Use the existing worker budget and session evidence, not Kensa CLI commands or `.tms` files. Link an in-scope follow-up to the observation that prompted it. Save unrelated questions for later; do not silently expand a fixed plan. |
| ISTQB® [CTFL v4.0.1 syllabus](https://istqb.org/?sdm_process_download=1&download_id=3345), §§4.2, 4.4.2, 5.1.1, 5.2.3 and 5.5 | Coverage depends on which defined items were exercised. Exploration complements systematic design. Likelihood and impact inform priorities. Defect reports need context, steps, actual and expected outcomes. | State exclusions and unresolved assumptions. Use 1–3 impact and likelihood ratings as local prioritization judgments, not measured probabilities or an ISTQB-prescribed scale. Separate observed failure and business impact from a possible cause. |

For example, if a requirement caps a booking at **eight guests**, try seven, eight and nine. Verify the saved guest count for accepted bookings and that rejection creates no booking. If eight is merely the largest option seen on screen, ask whether it is the intended limit before reporting a defect. Three cases around that limit say nothing about the lower bound.

## What the local roles add

The [QA Lab contract](../SUBRATRESOURCES/AI-QA-Lab-QA-Agent-Clean/AGENTS.md) defines seven [role profiles](../SUBRATRESOURCES/AI-QA-Lab-QA-Agent-Clean/.github/agents/). They change the questions a tester asks, not the authority to act. They need not become seven browser workers.

- **Business analyst and functional QA tester:** trace cases to real requirement IDs, surface conflicts and verify resulting values or state rather than successful clicks. Missing expectations call for clarification; missing evidence cannot support a pass.
- **Exploratory tester and end user:** try ordinary mistakes, interruptions and recovery. Distinguish confusing behavior from a violated requirement.
- **Accessibility and security testers:** check observable keyboard, focus and labeling behavior and documented UI permissions using approved identities. These checks do not establish WCAG conformance or server-side enforcement.
- **QA reviewer:** audit evidence and conflicting verdicts without running a browser. The [local governance standard](../SUBRATRESOURCES/AI-QA-Lab-QA-Agent-Clean/knowledge/governance-and-evidence.md) separately requires repeated critical cases, a recheck of failures, sampling at least 20% of passes and human sign-off. A second worker attempting reproduction is neither that audit nor human approval. Preserve the original observation alongside reproduced, not reproduced or inconclusive results.

The lab targets a separate simulator and an editor browser. Keep [Qascade’s own run contract](../AGENTS.md): bounded Playwright workers, owner-scoped artifacts and credentials, and the original brief as authority. Use logs to explain observations, not to invent business rules. Keep suite, Change Impact and Scenario Discovery selections exact; apply adaptive planning only where the user authorized exploration.

## Reuse terms

- [quality-skills license](https://github.com/aks-builds/quality-skills/blob/main/LICENSE): MIT, © 2026 aks-builds. [QA_agents license](https://github.com/kensa-ide/QA_agents/blob/main/LICENSE): MIT, © 2026 Roman Pluzhnikov. Both permit modification and commercial reuse. If copying or distributing substantial portions, retain the respective copyright and permission notices; carry the full license with the material. The links here are not a substitute for those notices.
- [ISTQB® CTFL v4.0.1](https://istqb.org/certifications/certified-tester-foundation-level-ctfl-v4-0/#downloads), copyright notice, p. 2: the syllabus authors and ISTQB® set specific terms for acknowledged noncommercial extracts, training, articles and books. Other uses require prior written approval. Reference the techniques in original language; do not embed syllabus text in product prompts or imply accreditation.
- No separate reuse license was evident in the [local QA Lab snapshot](../SUBRATRESOURCES/AI-QA-Lab-QA-Agent-Clean/). Treat it as internal guidance, not as MIT-licensed prompt material.

## How to demonstrate a capability gain

Compare baseline and skill-guided runs on the same resettable fixtures, including clean controls and known defects. Hold the model, brief, identity, build and action budget constant. Repeat runs, retain evidence and have reviewers adjudicate reports without knowing the variant. Report counts and denominators:

- **Detection:** distinct known defects found / known in-scope defects. Count duplicate reports once. Review unexpected genuine defects separately.
- **Precision:** confirmed distinct findings / distinct findings reviewed. Show unresolved reports and false alarms on clean controls separately.
- **Coverage:** predefined rules, boundaries or transitions exercised with evidence / eligible items. Break out blocked and untested items. Without an inventory, report observations rather than a percentage.
- **Reliability and cost:** report repeated-run disagreements, reproduction outcomes, steps, elapsed time and token usage per run, including verification work.

These are proposed measurements. No detection, coverage or reliability improvement was measured in this review.
