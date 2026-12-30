import assert from "node:assert/strict";
import test from "node:test";
import { memoryBlock, summarizeMemory } from "./qa-memory";
import type { Bug, TestCase, WorkerSummary } from "./types";

const origin = "https://shop.example";
const bug: Bug = {
  id: 1, title: "Shipping charged at threshold", url: `${origin}/cart?session=private`, severity: "high",
  actual: "private", expected: "private", description: "private", steps: ["private"],
  verification: { status: "reproduced", notes: "private", workerId: "check" },
};
const check: TestCase = {
  id: "fee", title: "Free shipping at $50", status: "failed", notes: "private", bugIds: [1],
  qa: { technique: "boundary", impact: 3, likelihood: 2, risk: "private", oracle: "private", requirementIds: [] },
};
const worker: WorkerSummary = { id: "worker", name: "Cart", status: "complete", bugs: 1, testCases: [check] };

test("recurrence counts distinct runs, ignores unrelated or disputed bugs, and preserves the latest Jira observation", () => {
  const issue = { key: "QA-9", url: "private", bugIds: [1], outcome: "reproduced" as const };
  const memory = summarizeMemory(origin, [
    { id: "latest", createdAt: 2, workers: [worker, { ...worker, verification: true }], retested: [{ ...issue, outcome: "not_reproduced" }], bugs: [
      bug, { ...bug, id: 2 }, { ...bug, title: "Different origin", url: `${origin}:8443/cart` },
      { ...bug, title: "Disputed", verification: { ...bug.verification!, status: "not_reproduced" } },
      { ...bug, title: "Unverified", verification: undefined },
    ] },
    { id: "prior", createdAt: 1, workers: [worker], retested: [issue], bugs: [{ ...bug, url: `${origin}/cart` }] },
  ]);
  assert.deepEqual(memory.defects, [{ title: bug.title, runId: "latest", bugId: 1, runs: 2 }]);
  assert.deepEqual(memory.retests, [{ key: "QA-9", outcome: "not_reproduced", runId: "latest" }]);
  assert.deepEqual(memory.techniques, [{ technique: "boundary", checked: 2, linked: 2 }]);
  assert.deepEqual(memory.workflows, [{ title: check.title, runId: "latest" }]);
  assert.doesNotMatch(memoryBlock(memory), /private/);
});

test("no unsupported evidence or sensitive labels are recalled, and an empty history costs no prompt text", () => {
  const memory = summarizeMemory(origin, [{ id: "run", createdAt: 1, bugs: [], workers: [{ ...worker, testCases: [
    { ...check, status: "blocked" }, { ...check, notes: " " }, { ...check, title: "Contact me@example.com" },
    { ...check, title: "sk-abcdefghijklmnopqrst" }, { ...check, title: "See https://shop.example/?token=private" },
  ] }] }]);
  assert.deepEqual(memory.workflows, []);
  assert.deepEqual(memory.techniques, [{ technique: "boundary", checked: 3, linked: 0 }]);
  assert.equal(memoryBlock(summarizeMemory(origin, [])), "");
});
