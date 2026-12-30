import assert from "node:assert/strict";
import test from "node:test";
import { applicationIndex, regressionAdvice, regressionOutcome } from "./application-view";
import type { SessionSummary } from "./types";

const suite = { id: "cart", name: "Cart", description: "", revision: 2, targetUrl: "https://shop.example/cart", archived: false, tags: [], updatedAt: 1, caseCount: 2, enabledCount: 2 };
const run: SessionSummary = {
  id: "a", prompt: "https://SHOP.example:443/login\nSee https://other.example", status: "complete", createdAt: 1,
  activeWorkers: 0, workerCount: 1, lastEventAt: 1, bugs: 0, suiteRun: { suiteId: "cart", executionId: "e", suiteRevision: 2 },
  caseCounts: { total: 2, passed: 2, blocked: 0, failed: 0, pending: 0, running: 0, not_applicable: 0 },
};

test("the target owns the run, not reference links or a different deployment", () => {
  const apps = applicationIndex([run, { ...run, id: "b", prompt: "shop.example:8443/cart" }], [suite, { ...suite, archived: true }], [
    { id: "pr", origins: ["https://shop.example"], repository: "shop/store", pullNumber: 1, title: "Cart", status: "ready", createdAt: 1 },
  ], []);
  assert.deepEqual([...apps.keys()], ["https://shop.example", "https://shop.example:8443"]);
  const shop = apps.get("https://shop.example")!;
  assert.deepEqual(shop.runs, [run]);
  assert.deepEqual(shop.suites, [suite]);
  assert.equal(shop.changes[0].id, "pr");
  assert.deepEqual(apps.get("https://shop.example:8443")?.changes, []);
});

test("history distinguishes recorded checks from blocked, interrupted and unknown runs", () => {
  assert.equal(regressionOutcome(run), "Passed");
  assert.equal(regressionOutcome({ ...run, status: "error" }), "Incomplete");
  assert.equal(regressionOutcome({ ...run, caseCounts: undefined }), "Incomplete");
  assert.equal(regressionOutcome({ ...run, caseCounts: { ...run.caseCounts!, passed: 0, blocked: 2 } }), "Blocked");
  assert.equal(regressionOutcome({ ...run, caseCounts: { ...run.caseCounts!, passed: 0, blocked: 1, failed: 1 } }), "Failed");
  assert.equal(regressionOutcome({ ...run, caseCounts: { ...run.caseCounts!, passed: 1, not_applicable: 1 } }), "Incomplete");
});

test("a partial retry, older suite revision or interrupted run cannot clear current coverage", () => {
  assert.match(regressionAdvice(suite, run), /passed/);
  assert.match(regressionAdvice(suite, { ...run, caseCounts: { ...run.caseCounts!, total: 1, passed: 1 } }), /incomplete/);
  assert.match(regressionAdvice({ ...suite, revision: 3 }, run), /updated/);
  assert.match(regressionAdvice(suite, { ...run, status: "error" }), /incomplete/);
  assert.match(regressionAdvice(suite, { ...run, caseCounts: { ...run.caseCounts!, passed: 0, failed: 1, blocked: 1 } }), /Retest 1 failed · 1 blocked/);
});
