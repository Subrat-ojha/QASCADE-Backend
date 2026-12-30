import assert from "node:assert/strict";
import test from "node:test";
import { qualityMarkdown, qualityReport } from "./quality-report";
import type { Session, TestCase } from "./types";

const qa: NonNullable<TestCase["qa"]> = {
  technique: "Boundary", impact: 3, likelihood: 2, risk: "Duplicate order", oracle: "One receipt", requirementIds: ["ORD-1"],
};
const passed: TestCase = { id: "C1", title: "Submit twice", status: "passed", notes: "One receipt shown", qa };

function session(...testCases: TestCase[]): Session {
  return {
    id: "abcd1234", prompt: "Orders", createdAt: 1, status: "complete", events: [], bugs: [], videos: [],
    workers: [{ id: "worker", name: "Checkout", status: "complete", bugs: 0, testCases }],
    strategy: { domain: "Retail", questions: [], exclusions: [] },
    knowledge: { id: "orders", name: "Orders", revision: 1, requirementIds: ["ORD-1"], content: "" },
  };
}

test("only evidenced completed coverage can support a scoped recommendation", () => {
  const run = session(passed);
  assert.equal(qualityReport(run).recommendation, "Consider release for tested scope");
  for (const incomplete of [
    session(), session({ ...passed, qa: undefined }), { ...run, status: "stopped" as const },
    { ...run, workers: undefined, testCases: [passed] }, { ...run, workers: undefined },
    { ...run, strategy: undefined }, { ...run, knowledge: undefined },
    { ...run, strategy: { ...run.strategy!, exclusions: ["Refunds"] } },
  ]) assert.equal(qualityReport(incomplete).recommendation, "Review before release");
});

test("verifier cases, pending, blocked, inapplicable and unsupported passes never cover a requirement", () => {
  const run = session({ ...passed, status: "blocked" }, { ...passed, id: "C2", status: "pending" },
    { ...passed, id: "C3", status: "not_applicable" }, { ...passed, id: "C4", notes: "  " });
  run.workers!.push({ id: "verify", name: "Verifier", status: "complete", bugs: 0, verification: true, testCases: [passed] });
  run.knowledge!.requirementIds.push("ORD-2");
  const report = qualityReport(run);
  assert.equal(report.recommendation, "Hold release");
  assert.deepEqual(report.uncovered, ["ORD-1", "ORD-2"]);
  assert.equal(report.counts.total, 4);
  assert.equal(report.highRisk.length, 4);
  assert.match(report.missing.join(), /C4/);
  assert.doesNotMatch(qualityMarkdown(run), /Verifier/);
});

test("failure is traced as tested, not cleared by a second worker failing to reproduce", () => {
  const run = session({ ...passed, id: "C2", status: "failed", notes: "Two receipts", bugIds: [1], qa: { ...qa, followUpOf: "C1" } });
  run.bugs.push({ id: 1, title: "Duplicate order", description: "Two orders", severity: "critical", expected: "One", actual: "Two", steps: ["Submit twice"], url: "https://example.test",
    businessImpact: "Double charge", causeHypothesis: "Race", verification: { workerId: "check", status: "not_reproduced", notes: "One receipt", screenshot: "proof.jpg" } });
  const report = qualityReport(run);
  assert.equal(report.recommendation, "Hold release");
  assert.match(report.actions[0], /QAS-ABCD1234-01/);
  assert.deepEqual(report.uncovered, []);
  assert.match(report.trace[0].outcomes[0], /C2 \(failed\)/);
  const markdown = qualityMarkdown(run);
  assert.match(markdown, /follow-up of C1/);
  assert.match(markdown, /Not reproduced by check/);
  assert.match(markdown, /check\/files\/proof.jpg/);
  assert.match(markdown, /Double charge/);
  assert.match(markdown, /hypothesis.*Race/);
});

test("partial answers preserve open question numbers and untrusted text stays inline", () => {
  const run = session(passed);
  run.strategy!.questions = ["Currency?", "Refunds?\n## Approved <img>", "Location?"];
  run.strategy!.answers = "1. GBP\n2.   \n3. London";
  assert.deepEqual(qualityReport(run).questions, ["2. Refunds?\n## Approved <img>"]);
  assert.equal(qualityReport(run).recommendation, "Review before release");
  const markdown = qualityMarkdown(run);
  assert.match(markdown, /2\. Refunds\?/);
  assert.doesNotMatch(markdown, /\n## Approved|<img>/);
});
