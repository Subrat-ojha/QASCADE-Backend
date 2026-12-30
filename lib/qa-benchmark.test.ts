import assert from "node:assert/strict";
import test from "node:test";
import { score, worksheet } from "./qa-benchmark";
import type { Session } from "./types";

const session: Session = {
  id: "test", status: "complete", createdAt: 0, prompt: "Test", events: [], videos: [], cost: 0.012,
  bugs: [{ id: 7, severity: "high", title: "Promo reused", description: "Repeated discount", actual: "$20 off", expected: "$10 off", steps: ["Apply twice"], url: "http://127.0.0.1:4173/" }],
  workers: [{ id: "child", name: "Basket", status: "complete", bugs: 1, testCases: [
    { id: "1", status: "failed", title: "Repeat promo" }, { id: "2", status: "blocked", title: "Check receipt" },
  ] }],
};

test("deduplicates detection and coverage without hiding noisy claims or blocked scenarios", () => {
  const review = worksheet(session);
  assert.deepEqual(review.findings[0].report, session.bugs[0]);
  assert.throws(() => score(review), /Assign every report/);
  const finding = { ...review.findings[0], match: "stack", evidence: 2, impact: 1 };
  review.findings = [finding, finding, { ...finding, match: "none", evidence: 0, impact: 0 }];
  review.identifiedGaps = Array(2).fill({ gap: "case", quote: "Should lowercase work?" });
  assert.throws(() => score(review), /Grade/);
  review.scenarios[0].quality = 2;
  review.scenarios[0].areas = ["promo", "promo"];
  review.scenarios[1].quality = 1;
  review.scenarios[1].areas = ["receipt"];
  assert.throws(() => score(review), /Only executed/);
  review.scenarios[1].areas = [];
  const result = score(review);
  assert.equal(result.recall, 1 / 5);
  assert.equal(result.precision, 1 / 3);
  assert.equal(result.duplicates, 1);
  assert.equal(result.unmatched, 1);
  assert.equal(result.criticalRecall, 1 / 2);
  assert.deepEqual(result.missedCritical, ["receipt"]);
  assert.equal(result.gapRecall, 1 / 3);
  assert.equal(result.coverage, 1 / 6);
  assert.equal(result.scenarioQuality, 3 / 4);
  assert.equal(result.evidence, 2 / 3);
  assert.equal(result.businessImpact, 1 / 3);
  assert.equal(result.seconds, null);
  assert.equal(result.costUSD, session.cost);
});

test("rejects child and active sessions; unknown cost and empty denominators are not zero", () => {
  assert.throws(() => worksheet({ ...session, parentId: "parent" }), /parent/);
  assert.throws(() => worksheet({ ...session, status: "running" }), /finished/);
  for (const participant of ["junior", "mid", "senior"] as const) {
    const review = worksheet({ participant, id: "unit-test", scenarios: [], findings: [], questions: [], seconds: 18 });
    const result = score(review);
    assert.equal(result.participant, participant);
    assert.equal(result.precision, null);
    assert.equal(result.scenarioQuality, null);
    assert.equal(result.recall, 0);
    assert.equal(result.seconds, 18);
    assert.equal(result.costUSD, null);
    review.cost = -1;
    assert.throws(() => score(review), /non-negative/);
  }
});
