import assert from "node:assert/strict";
import test from "node:test";
import { candidateDefinition, compareRediscovery, fingerprint, normalizeConfig, promotionCases, selectedReviewed, updateCandidates, validationPrompt, validationResults } from "./scenario-model";
import type { ScenarioCandidate, ScenarioDiscovery, ScenarioValidation } from "./scenario-types";
import type { RegressionSuite } from "./suite-types";
import type { Session } from "./types";

function fixture(): { discovery: ScenarioDiscovery; candidate: ScenarioCandidate; validation: ScenarioValidation } {
  const candidate: ScenarioCandidate = { id: "SC-123456abcdef", revision: 1, status: "reviewed", title: "Invalid amount does not consume quota", preconditions: "An authorized test account has remaining quota", steps: ["Open the amount form", "Enter a negative amount", "Inspect validation and remaining quota"], expectedResult: "The invalid amount is rejected and quota is unchanged", oracle: "user", role: "visitor", evidenceStateIds: [], sourceKind: "hypothesis", rationale: "A negative variant; not exercised during discovery", history: [], fingerprint: "", change: "new" };
  candidate.fingerprint = fingerprint(candidate);
  const validation: ScenarioValidation = { id: "attempt", requestKey: "attempt-key", createdAt: 1, status: "complete", sessionId: "run", candidates: [{ id: candidate.id, revision: candidate.revision, definition: candidateDefinition(candidate) }] };
  const discovery: ScenarioDiscovery = { id: "discovery", ownerId: "owner", revision: 1, config: normalizeConfig({ targetUrl: "https://example.com" }), status: "complete", createdAt: 1, updatedAt: 1, states: [], transitions: [], candidates: [candidate], blockers: [], actionsTaken: 0, modelCalls: 0, usage: { input: 0, output: 0, calls: 0 }, validations: [validation], notObservedCandidateIds: [] };
  return { discovery, candidate, validation };
}

test("discovery scope retains exact custom ports and rejects broader or malformed hosts", () => {
  const config = normalizeConfig({ targetUrl: "http://localhost:4173/start" });
  assert.deepEqual(config.allowedDomains, ["localhost:4173"]);
  assert.equal(config.targetUrl, "http://localhost:4173/start");
  assert.deepEqual(normalizeConfig({ targetUrl: "http://localhost:4173/start", allowedDomains: ["localhost:4173", "api.example.com:8443"] }).allowedDomains, ["localhost:4173", "api.example.com:8443"]);
  assert.deepEqual(normalizeConfig({ targetUrl: "http://[::1]:4173/start" }).allowedDomains, ["[::1]:4173"]);
  assert.throws(() => normalizeConfig({ targetUrl: config.targetUrl, allowedDomains: ["localhost"] }), /host and port/);
  for (const host of ["localhost:4173/path", "localhost:4173?query", "localhost:4173#fragment", "user@localhost:4173", "*.example.com", "localhost:65536", "https://localhost:4173"]) {
    assert.throws(() => normalizeConfig({ targetUrl: config.targetUrl, allowedDomains: ["localhost:4173", host] }), /exact hosts/);
  }
});

test("candidate review preserves frozen validation expectations and rejects stale edits", () => {
  const { discovery, candidate, validation } = fixture();
  const update = { ...candidate, expectedResult: "The exact negative input is rejected without changing quota", revision: 1, status: "reviewed" };
  const edited = updateCandidates(discovery, { revision: 1, candidates: [update] });
  assert.equal(edited.candidates[0].revision, 2);
  assert.equal(edited.candidates[0].history[0].definition.expectedResult, candidate.expectedResult);
  assert.equal(edited.validations[0].candidates[0].definition.expectedResult, candidate.expectedResult);
  edited.candidates[0].steps.push("A later revision-only action");
  assert.deepEqual(validation.candidates[0].definition.steps, candidate.steps);
  const prompt = validationPrompt(edited, validation);
  assert.ok(prompt.includes(candidate.expectedResult));
  assert.ok(!prompt.includes(update.expectedResult));
  assert.throws(() => updateCandidates(edited, { revision: 1, candidates: [update] }), /changed/);
  assert.throws(() => updateCandidates(edited, { revision: edited.revision, candidates: [update] }), /changed/);
  assert.throws(() => updateCandidates({ ...discovery, status: "running" }, { revision: 1, candidates: [update] }), /exploration to end/);
  assert.throws(() => updateCandidates(discovery, { revision: 1, candidates: [{ ...update, oracle: "observed" }] }), /Confirm the expected outcome/);
  assert.throws(() => selectedReviewed({ ...discovery, candidates: [{ ...candidate, status: "suggested" }] }, [candidate.id]), /reviewed/);
  const state = { id: "state", url: discovery.config.targetUrl, title: "Amount", role: candidate.role, signature: "amount", observation: "Amount form", actions: [], path: [], observedAt: 1 };
  const withState = { ...discovery, states: [state] };
  assert.throws(() => updateCandidates(withState, { revision: 1, candidates: [{ ...update, sourceKind: "observed", evidenceStateIds: [state.id] }] }), /hypothesis/);
  const observed = { ...candidate, sourceKind: "observed" as const, evidenceStateIds: [state.id] };
  assert.throws(() => updateCandidates({ ...withState, candidates: [observed] }, { revision: 1, candidates: [{ ...observed, steps: ["A journey that was never executed"] }] }), /hypothesis/);
});

test("negative-path hypotheses and evidence-free worker claims never become passing validations", () => {
  const { candidate, validation } = fixture();
  const session: Session = { id: "run", ownerId: "owner", prompt: "", status: "complete", createdAt: 1, events: [], bugs: [], videos: [] };
  assert.equal(validationResults(validation, session, [])[0].status, "not_recorded");
  const worker: Session = { ...session, id: "worker", parentId: "run", testCases: [{ id: candidate.id, title: candidate.title, status: "passed", notes: "The error and quota were inspected" }] };
  assert.equal(validationResults(validation, session, [worker])[0].status, "inconclusive");
  worker.events = [{ type: "step", at: 2, label: "Inspect validation and quota", ok: true, screenshot: "step-2.png" }];
  assert.equal(validationResults(validation, session, [worker])[0].status, "passed");
  worker.bugs = [{ id: 7, title: "Quota changed", severity: "low", description: "An observed discrepancy", steps: ["Enter invalid amount"], expected: "Quota unchanged", actual: "Quota decreased", url: "https://example.com" }];
  worker.testCases![0].bugIds = [7, 999];
  assert.deepEqual(validationResults(validation, session, [worker])[0].evidence, [{ sessionId: worker.id, workerId: worker.id, caseId: candidate.id, bugIds: [7] }]);
  assert.equal(validationResults(validation, { ...session, status: "error" }, [worker])[0].status, "inconclusive");
  assert.equal(validationResults(validation, session, [{ ...worker, parentId: "foreign-run" }])[0].status, "not_recorded");
  worker.testCases![0].status = "blocked";
  worker.testCases![0].notes = "The account has no remaining quota; the negative variant could not be tested";
  assert.equal(validationResults(validation, session, [worker])[0].status, "blocked");
});

test("promotion copies exact reviewed definitions into disabled drafts and labels unvalidated revisions honestly", () => {
  const { discovery, candidate } = fixture();
  const suite: RegressionSuite = { id: "suite", name: "Checks", description: "", tags: [], targetUrl: discovery.config.targetUrl, options: {}, cases: [], fixtures: [], revision: 4, createdAt: 1, updatedAt: 1, archived: false };
  const [draft] = promotionCases(discovery, suite, [candidate]);
  assert.equal(draft.enabled, false);
  assert.equal(draft.expectedResult, candidate.expectedResult);
  assert.deepEqual(draft.steps, candidate.steps);
  assert.deepEqual(draft.discoverySource, { discoveryId: discovery.id, candidateId: candidate.id, revision: 1, validationSessionId: "run" });
  assert.ok(draft.tags.includes("unvalidated"));
  discovery.validations[0].results = [{ id: candidate.id, status: "failed", notes: "Observed incorrect quota change", evidence: [{ sessionId: "run", workerId: "worker", caseId: candidate.id, bugIds: [1] }] }];
  assert.ok(promotionCases(discovery, suite, [candidate])[0].tags.includes("unvalidated"));
  discovery.validations[0].results[0].status = "passed";
  assert.ok(promotionCases(discovery, suite, [candidate])[0].tags.includes("validated"));
  assert.ok(promotionCases(discovery, suite, [{ ...candidate, revision: 2 }])[0].tags.includes("unvalidated"));
});

test("rediscovery preserves prior reviews, carries exact rejections and records unobserved gaps", () => {
  const { discovery, candidate } = fixture();
  const rejected = { ...candidate, status: "rejected" as const };
  const omitted = { ...candidate, id: "SC-000000000002", title: "A route not reached by this crawl", fingerprint: "other" };
  const previous = { ...discovery, candidates: [rejected, omitted] };
  const incoming = { ...discovery, id: "next", candidates: [{ ...candidate, id: "SC-000000000003", status: "suggested" as const }] };
  const compared = compareRediscovery(incoming, previous);
  assert.equal(compared.candidates[0].status, "rejected");
  assert.equal(compared.candidates[0].change, "unchanged");
  assert.equal(compared.candidates[0].previousCandidateId, rejected.id);
  assert.deepEqual(compared.notObservedCandidateIds, [omitted.id]);
  assert.equal(previous.candidates[0].expectedResult, candidate.expectedResult);
  const changed = compareRediscovery({ ...incoming, candidates: [{ ...incoming.candidates[0], expectedResult: "A changed proposal" }] }, previous);
  assert.equal(changed.candidates[0].change, "changed");
  assert.equal(changed.candidates[0].status, "suggested");
});
