import assert from "node:assert/strict";
import test from "node:test";
import type pg from "pg";
import { endRun, markSessionError, registerRun } from "./store";
import { runTool, type ToolContext } from "./tools";
import type { Session, TestCase } from "./types";

const START = 1_700_000_000_000;
const terminalStatuses = ["passed", "failed", "blocked", "not_applicable"] as const;

function context(testCase: TestCase): ToolContext {
  return {
    browser: { cancelReproduction: () => false } as ToolContext["browser"],
    dir: "",
    fixturesDir: "",
    bugs: [{ id: 1, title: "Observed defect", severity: "medium", description: "Observed failure", steps: ["Submit"], expected: "Success", actual: "Error", url: "https://example.test" }],
    signal: new AbortController().signal,
    testCases: [testCase],
  };
}

for (const status of terminalStatuses) {
  test(`${status} records its observed completion time and preserves it for repeated outcomes`, async (t) => {
    let now = START;
    const clock = t.mock.method(Date, "now", () => now);
    const testCase: TestCase = { id: "case-1", title: "Check submission", status: "running" };
    const ctx = context(testCase);
    const cancel = t.mock.method(ctx.browser, "cancelReproduction", () => false);
    const args = { id: testCase.id, status, notes: "  Observed evidence  ", bug_ids: status === "failed" ? [1, 1] : [] };

    assert.deepEqual(await runTool("record_test", args, ctx), { text: `Test case-1 recorded as ${status}.` });
    assert.equal(testCase.status, status);
    assert.equal(testCase.notes, "Observed evidence");
    assert.equal(testCase.completedAt, START);
    assert.deepEqual(testCase.bugIds, status === "failed" ? [1] : []);

    now += 1000;
    await runTool("record_test", { ...args, notes: "Updated evidence" }, ctx);
    assert.equal(testCase.completedAt, START);
    assert.equal(testCase.notes, "Updated evidence");
    assert.equal(clock.mock.callCount(), 1);
    assert.equal(cancel.mock.callCount(), 2);

    // A fresh observation may timestamp a legacy outcome; reading old results must not.
    delete testCase.completedAt;
    now += 1000;
    await runTool("record_test", args, ctx);
    assert.equal(testCase.completedAt, now);
    assert.equal(clock.mock.callCount(), 2);
  });
}

test("suite checkpoints follow the current outcome and never survive reopening or capture failure", async () => {
  const item: TestCase = { id: "case-1", title: "Submission", status: "pending" };
  const ctx = context(item);
  ctx.visualCheckpoints = true;
  ctx.browser.screenshot = async () => "shot-001.jpg";
  const record = (status: string) => runTool("record_test", { id: item.id, status, notes: "Observed", bug_ids: [1] }, ctx);
  await record("failed");
  assert.equal(item.visualCheckpoint, "shot-001.jpg");
  await record("running");
  assert.equal(item.visualCheckpoint, undefined);
  await record("passed");
  assert.equal(item.visualCheckpoint, "shot-001.jpg");
  ctx.browser.screenshot = async () => undefined;
  await record("passed");
  assert.equal(item.visualCheckpoint, undefined);
});

test("failed-to-passed corrections get a new time while preserving omitted finding links", async (t) => {
  let now = START;
  t.mock.method(Date, "now", () => now);
  const testCase: TestCase = { id: "case-1", title: "Check submission", status: "pending" };
  const ctx = context(testCase);
  await runTool("record_test", { id: testCase.id, status: "failed", notes: "Submission failed", bug_ids: [1] }, ctx);
  now += 1000;
  await runTool("record_test", { id: testCase.id, status: "passed", notes: "Submission now succeeds" }, ctx);
  assert.equal(testCase.status, "passed");
  assert.equal(testCase.completedAt, now);
  assert.deepEqual(testCase.bugIds, [1]);
});

test("reopening removes the terminal time and still discards an open reproduction", async (t) => {
  let now = START + 1000;
  const clock = t.mock.method(Date, "now", () => now);
  const testCase: TestCase = { id: "case-1", title: "Check submission", status: "passed", completedAt: START };
  const ctx = context(testCase);
  t.mock.method(ctx.browser, "cancelReproduction", () => true);
  assert.deepEqual(await runTool("record_test", { id: testCase.id, status: "running", notes: "Checking again" }, ctx), {
    text: "Test case-1 recorded as running. The open bug reproduction was discarded because you recorded a test outcome; call begin_reproduction again right before redoing a bug's steps.",
  });
  assert.equal(testCase.status, "running");
  assert.equal(Object.hasOwn(testCase, "completedAt"), false);
  assert.equal(clock.mock.callCount(), 0);
  now += 1000;
  await runTool("record_test", { id: testCase.id, status: "passed", notes: "Rechecked successfully" }, ctx);
  assert.equal(testCase.completedAt, now);
});

test("rejected outcomes preserve all prior evidence and timing; failures still require confirmed findings", async (t) => {
  const clock = t.mock.method(Date, "now", () => START + 1000);
  const testCase: TestCase = { id: "case-1", title: "Check submission", status: "passed", notes: "Prior evidence", completedAt: START, bugIds: [1] };
  const before = structuredClone(testCase);
  const ctx = context(testCase);
  const cancel = t.mock.method(ctx.browser, "cancelReproduction", () => false);
  const args = { id: testCase.id, status: "blocked", notes: "New evidence" };
  const rejected: [Record<string, unknown>, RegExp][] = [
    [{ ...args, id: "unknown" }, /No assigned test case/],
    [{ ...args, status: "pending" }, /Invalid test case status/],
    [{ ...args, notes: "  " }, /require observed evidence/],
    [{ ...args, status: "running", notes: "" }, /require observed evidence/],
    [{ ...args, bug_ids: "1" }, /bug_ids must contain IDs/],
    [{ ...args, bug_ids: [1.5] }, /bug_ids must contain IDs/],
    [{ ...args, status: "failed", bug_ids: [99] }, /bug_ids must contain IDs/],
    [{ ...args, status: "failed" }, /failed case needs at least one confirmed finding/],
    [{ ...args, status: "failed", bug_ids: [] }, /failed case needs at least one confirmed finding/],
  ];
  for (const [invalid, error] of rejected) {
    await assert.rejects(runTool("record_test", invalid, ctx), error);
    assert.deepEqual(testCase, before);
  }
  assert.equal(clock.mock.callCount(), 0);
  assert.equal(cancel.mock.callCount(), 0);
});

test("interrupted runs timestamp only unfinished cases through the store API", async (t) => {
  let now = START;
  t.mock.method(Date, "now", () => now);
  const global = globalThis as typeof globalThis & { __qaPool?: pg.Pool };
  const previousPool = global.__qaPool;
  const persisted = new Map<string, Session>();
  global.__qaPool = { query: async (sql: string, values: unknown[]) => {
    if (sql.includes("insert into qa_sessions")) {
      persisted.set(String(values[0]), JSON.parse(String(values[12])));
    } else {
      assert.match(sql, /^delete from qa_run_credentials/);
    }
    return { rows: [], rowCount: 1 };
  } } as unknown as pg.Pool;
  try {
    for (const workerRun of [false, true]) {
      const terminal: TestCase[] = [
        ...terminalStatuses.map((status, index) => ({ id: `terminal-${index}`, title: "Already observed", status, notes: "Keep evidence", completedAt: START - 1000 })),
        { id: "legacy", title: "Legacy result", status: "passed" },
      ];
      const originalTerminal = structuredClone(terminal);
      const cases: TestCase[] = [
        { id: "pending", title: "Not started", status: "pending" },
        { id: "running", title: "In progress", status: "running", notes: "Partial evidence", completedAt: START - 2000 },
        ...terminal,
      ];
      const session: Session = {
        id: workerRun ? "casetimingworkers" : "casetiminglegacy",
        prompt: "Check submission", status: "running", createdAt: START - 10_000,
        events: [], bugs: [], videos: [],
      };
      if (workerRun) session.workers = [{ id: "worker-1", name: "Submission", status: "running", bugs: 0, testCases: cases }];
      else session.testCases = cases;
      registerRun(session);
      try {
        await markSessionError(session.id, "Worker interrupted.");
        assert.equal(session.status, "error");
        assert.deepEqual(cases.slice(0, 2), [
          { id: "pending", title: "Not started", status: "blocked", notes: "Worker interrupted.", completedAt: now },
          { id: "running", title: "In progress", status: "blocked", notes: "Partial evidence\nWorker interrupted.", completedAt: now },
        ]);
        assert.deepEqual(cases.slice(2), originalTerminal);
        const saved = persisted.get(session.id)!;
        assert.deepEqual(workerRun ? saved.workers![0].testCases : saved.testCases, cases);
        now += 1000;
        await markSessionError(session.id, "Another interruption.");
        assert.equal(cases[0].completedAt, now - 1000);
      } finally {
        endRun(session.id);
      }
    }
  } finally {
    global.__qaPool = previousPool;
  }
});
