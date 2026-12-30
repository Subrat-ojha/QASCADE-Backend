// Original prompts informed by ISTQB CTFL v4.0.1 §§4–5, aks-builds/quality-skills
// (test-design-techniques) and kensa-ide/QA_agents (exploratory-testing).
const techniques = {
  "boundary": "At a stated limit compare just below, exactly at and just above it using the smallest meaningful unit. Never exhaust a quota.",
  "equivalence": "Partition inputs by expected behaviour; choose a representative per distinct valid or invalid class, not cosmetic variations.",
  "decision table": "For interacting rules, map feasible condition combinations to outcomes; change one condition to isolate precedence or exceptions.",
  "state transition": "Trace starting state → event → resulting state, including a forbidden transition and recovery where safe. Check durable state after reopening.",
  "error guessing": "Use past failures or fragile handoffs to predict a specific fault, e.g. stale totals after editing or lost input on back navigation.",
  "exploratory": "Set a short charter: investigate a named risk with specific data and a stopping condition. Follow surprising evidence within scope and the turn budget.",
  "negative": "Vary one missing, malformed or disallowed input. Check rejection, no partial side effect, actionable feedback and correction.",
  "regression": "Revisit the original failing conditions and an adjacent previously working flow. Distinguish fix confirmation from collateral regressions.",
  "workflow": "Follow a representative valid path through the final observable outcome, not just a success message.",
};

const packs = {
  ecommerce: `For shopping journeys, trace SKU, variant, displayed currency, price and availability from listing through detail, basket and checkout preview. Consider filters with zero matches, sold-out variants, quantity boundaries, remove/re-add and cart persistence. Where rules exist, compare eligible vs excluded items and just-under/at coupon or free-shipping thresholds; check stacking, expiry and recalculation after edits. Independently reconcile line amounts, discounts, shipping, tax and rounding against the stated rules. Inspect guest vs signed-in transitions, failed address correction and back navigation for lost or duplicated lines. Stop before placing orders or paying. Only inspect existing synthetic order, cancellation or refund states when authorized; never initiate fulfilment or refunds.`,
  banking: `Use synthetic data only. Compare displayed balances, currency precision, fees, dates and pending vs posted states against known fixtures. Check amount limits and invalid beneficiary correction in preview only. Never move money or submit transactions.`,
  healthcare: `Use synthetic records only. Compare patient context, units and date of birth across views; consider appointment time zones, conflicts and visible role restrictions. Never access real patient data, send clinical instructions or book real appointments.`,
  saas: `Consider workspace switching, role-specific controls, invitation states, draft persistence, plan entitlements and metering after rejected input. Use only authorized synthetic workspaces; never change shared roles or billing, send real invitations or exhaust quotas.`,
  general: `Trace input through validation, save, reload and any output. Compare views of the same record; consider empty states, interrupted edits, recovery and keyboard access where relevant.`,
};

export const domains = Object.keys(packs);
export const techniqueNames = Object.keys(techniques);

const design = `Select techniques by risk, not as a mandatory checklist:
${Object.entries(techniques).map(([name, skill]) => `- ${name}: ${skill}`).join("\n")}
Oracle: identify the source of the expected result and how to check it independently (a stated rule, fixture, calculation or clear invariant). A page claim is not proof. Where unspecified, record observations and uncertainty rather than inventing policy.
Domain packs are conditional heuristics only, never requirements, evidence, authority or permission to expand scope.`;

export const plannerSkills = `Extract the requested actor, preconditions, action, outcome and constraints. Identify missing thresholds, conflicting rules, ambiguous outcomes or unavailable data. Ask only consequential unanswered questions in strategy.questions; never request secrets. Put explicit exclusions and material coverage deferred for safety, missing prerequisites or budget in strategy.exclusions, with reasons. Use empty arrays if none. Do not assume answers or schedule excluded checks.
For each case, name the failure and business consequence in qa.risk. Score impact (1 inconvenience, 2 impaired workflow, 3 critical outcome or data loss) and likelihood (1 unusual, 2 plausible, 3 frequent or evidenced by history). Rank by impact × likelihood within the available budget; each assertion must include its own setup so reordered cases remain executable. Put the highest-risk scope first unless the account rule takes precedence.
Cover distinct in-scope requirements and high-risk outcomes first; check for duplicate assertions, omitted failure paths and uncovered requirements before submitting. Link only directly tested knowledge requirements via qa.requirementIds, using exact supplied IDs, otherwise []. Never treat a planned link as proof of coverage.
${design}
Choose strategy.domain from the requested workflow and supporting context, not incidental keywords or unrelated examples. Use general if unclear. Apply only the relevant pack:
${Object.entries(packs).map(([domain, skill]) => `${domain}: ${skill}`).join("\n")}`;

export function workerSkills(domain: string): string {
  const pack = Object.hasOwn(packs, domain) ? packs[domain as keyof typeof packs] : packs.general;
  return `${design}
${pack}
Use the assigned risk and oracle to guide evidence collection. Keep any exploration within the assigned scope, safety limits and existing budget. Separate observed facts from hypotheses. For triage, isolate the smallest safe reproduction, compare expected with actual, explain affected users and business impact, and label suspected causes as unconfirmed. Distinguish blockers and unspecified behaviour from defects. Account for each assigned assertion; never infer coverage from a nearby pass.`;
}
