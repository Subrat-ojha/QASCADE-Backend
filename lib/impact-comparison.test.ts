import assert from "node:assert/strict";
import test from "node:test";
import { compareImpactRuns } from "./impact-comparison";
import type { ConnectedImpact } from "./impact-types";
import type { Session, TestCase } from "./types";
const impact: ConnectedImpact = { id: "i", repository: "owner/repo", pullNumber: 1, title: "Checkout", url: "https://github.com/owner/repo/pull/1", baseSha: "a", headSha: "b", createdAt: 1, status: "ready", summary: "", graph: { changedFiles: [], affectedFiles: [], warnings: [] }, warnings: [], usage: { input: 0, output: 0, calls: 0 }, tests: ["CI-001", "CI-002", "CI-003", "CI-004"].map((id) => ({ id, title: id, reason: "regression", kind: "new", priority: "recommended", affectedFiles: [], evidence: [], expectations: { base: "The contract holds.", head: "The contract holds." } })) };
const session = (id: string, cases: TestCase[], status: Session["status"] = "complete"): Session => ({ id, prompt: "", status, createdAt: 1, events: [], bugs: [], videos: [], testCases: cases });
const row = (id: string, status: TestCase["status"]): TestCase => ({ id, title: `[${id}] Check`, status });

test("paired outcomes distinguish regressions, resolutions and missing/blocked evidence", () => {
 const base = session("base", [row("CI-001", "passed"), row("CI-002", "failed"), row("CI-003", "passed"), row("CI-004", "blocked")]);
 const head = session("head", [row("CI-001", "failed"), row("CI-002", "passed"), row("CI-003", "passed")]);
 const result = compareImpactRuns(impact, base, head);
 assert.equal(result.status, "complete");
 assert.deepEqual(result.rows.map((item) => item.change), ["regression", "resolved", "unchanged", "inconclusive"]);
 assert.equal(result.rows[3].head, "not_recorded");
 assert.deepEqual(result.rows[0].headCaseLinks, [{sessionId:"head",workerId:"head",caseId:"CI-001"}]);
});

test("worker duplicates cannot hide failed or pending assignments behind a pass", () => {
 const base = session("base", [row("CI-001", "passed")]);
 const head: Session = { ...session("head", []), workers: [{id:"one",name:"One",status:"complete",bugs:1,testCases:[row("CI-001", "passed")]},{id:"two",name:"Two",status:"complete",bugs:1,testCases:[row("CI-001", "failed")]}] };
 const result = compareImpactRuns(impact, base, head);
 assert.equal(result.rows[0].change, "regression");
 assert.equal(result.rows[0].headCaseLinks.length, 2);
 head.workers![1].testCases[0].status = "pending";
 assert.equal(compareImpactRuns(impact, base, head).rows[0].change, "inconclusive");
});

test("unrun, live, unselected and prefix-colliding cases do not fabricate comparisons", () => {
 assert.equal(compareImpactRuns(impact, null, null).status, "waiting");
 const head = session("head", [{id:"other",title:"[CI-0010] Different case",status:"passed"}], "running");
 const result = compareImpactRuns({...impact,selectedIds:["CI-001"]}, session("base",[]), head);
 assert.equal(result.rows.length, 1);
 assert.equal(result.status, "waiting");
 assert.equal(result.rows[0].head, "not_recorded");
 assert.equal(result.rows[0].change, "inconclusive");
});
