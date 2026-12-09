import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type pg from "pg";
import type { query } from "./db";
import { AutomationError, createSuiteAutomation, nextSuiteRunAt } from "./suite-automation";
import { SuiteError } from "./suite-service";
import type { RegressionSuite, SuiteExecution } from "./suite-types";

type Schedule = { suite_id: string; owner_id: string; interval_minutes: number; next_run_at: Date; last_attempt_at?: Date; last_execution_id?: string | null; last_error?: string | null };

function fixture() {
  const now = Date.UTC(2026, 11, 9, 12);
  const suites = new Map<string, { owner: string; suite: RegressionSuite }>();
  const schedules = new Map<string, Schedule>();
  const tokens = new Map<string, { owner: string; hash: string }>();
  const locks = new Set<string>();
  const launches: { owner: string; suite: string; input: Record<string, unknown>; trigger: string }[] = [];
  const executions = new Map<string, { owner: string; execution: SuiteExecution }>();
  let startError: unknown;
  let executionError: string | undefined;
  let afterCommit: (() => void) | undefined;
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test" };

  function addSuite(id: string, owner = "alice") {
    const suite: RegressionSuite = {
      id, name: id, description: "Reviewed checkout assertions", tags: [], targetUrl: "https://app.example", options: {},
      cases: [{ id: "case-one", title: "Checkout rejects an expired card", preconditions: "Open checkout", steps: ["Submit an expired card"], expectedResult: "Payment rejected", tags: [], enabled: true }],
      fixtures: [], revision: 1, createdAt: now, updatedAt: now, archived: false,
    };
    suites.set(id, { owner, suite });
    return suite;
  }

  const db = (async (sql: string, values: unknown[] = []) => {
    const rows: unknown[] = [];
    if (sql.startsWith("insert into qa_suite_ci_tokens")) {
      const owned = suites.get(String(values[0]));
      if (owned && owned.owner === values[1] && !owned.suite.archived) {
        tokens.set(String(values[0]), { owner: String(values[1]), hash: String(values[2]) });
        rows.push({ suite_id: values[0] });
      }
    } else if (sql.startsWith("select token.owner_id")) {
      const token = tokens.get(String(values[0]));
      const owned = suites.get(String(values[0]));
      if (token && token.hash === values[1] && owned?.owner === token.owner && !owned.suite.archived) rows.push({ owner_id: token.owner });
    } else if (sql.startsWith("select id from qa_regression_suites")) {
      if (suites.get(String(values[0]))?.owner === values[1]) rows.push({ id: values[0] });
    } else if (sql.startsWith("delete from qa_suite_ci_tokens")) {
      if (tokens.get(String(values[0]))?.owner === values[1]) tokens.delete(String(values[0]));
    } else if (sql.startsWith("delete from qa_suite_schedules")) {
      if (schedules.get(String(values[0]))?.owner_id === values[1]) schedules.delete(String(values[0]));
    } else if (sql.startsWith("insert into qa_suite_schedules")) {
      const owned = suites.get(String(values[0]));
      if (owned && owned.owner === values[1] && !owned.suite.archived && owned.suite.revision === values[4]) {
        schedules.set(String(values[0]), { suite_id: String(values[0]), owner_id: String(values[1]), interval_minutes: Number(values[2]), next_run_at: values[3] as Date });
        rows.push({ suite_id: values[0] });
      }
    } else if (sql.startsWith("select schedule.suite_id")) {
      const schedule = schedules.get(String(values[0]));
      const owned = suites.get(String(values[0]));
      if (schedule && owned && schedule.owner_id === values[1] && !owned.suite.archived && schedule.next_run_at.getTime() === (values[2] as Date).getTime() && schedule.last_attempt_at?.getTime() === (values[3] as Date).getTime()) rows.push({ suite_id: values[0] });
    } else if (sql.startsWith("update qa_suite_schedules")) {
      const schedule = schedules.get(String(values[0]));
      if (schedule && schedule.owner_id === values[1] && schedule.last_attempt_at?.getTime() === (values[4] as Date).getTime() && schedule.next_run_at.getTime() === (values[5] as Date).getTime()) {
        schedule.last_execution_id = values[2] as string | null;
        schedule.last_error = values[3] as string | null;
      }
    } else throw new Error(`Unexpected test query: ${sql}`);
    return { rows, rowCount: rows.length };
  }) as typeof query;

  const pool = {
    connect: async () => {
      const held = new Set<string>();
      const pending = new Map<string, Schedule>();
      return {
        query: async (sql: string, values: unknown[] = []) => {
          if (sql === "begin") return { rows: [] };
          if (sql === "commit") {
            for (const [id, schedule] of pending) schedules.set(id, schedule);
            for (const id of held) locks.delete(id);
            afterCommit?.();
            return { rows: [] };
          }
          if (sql === "rollback") {
            for (const id of held) locks.delete(id);
            return { rows: [] };
          }
          if (sql.startsWith("select schedule.suite_id")) {
            const due = [...schedules.values()].filter((schedule) => {
              const owned = suites.get(schedule.suite_id);
              return !locks.has(schedule.suite_id) && owned?.owner === schedule.owner_id && !owned.suite.archived && schedule.next_run_at.getTime() <= (values[0] as Date).getTime();
            }).sort((a, b) => a.next_run_at.getTime() - b.next_run_at.getTime() || a.suite_id.localeCompare(b.suite_id)).slice(0, 5);
            for (const schedule of due) { locks.add(schedule.suite_id); held.add(schedule.suite_id); }
            return { rows: due.map((schedule) => ({ ...schedule })) };
          }
          if (sql.startsWith("update qa_suite_schedules")) {
            const existing = schedules.get(String(values[0]))!;
            pending.set(existing.suite_id, { ...existing, next_run_at: values[2] as Date, last_attempt_at: values[3] as Date, last_execution_id: null, last_error: null });
            return { rows: [] };
          }
          throw new Error(`Unexpected transaction query: ${sql}`);
        },
        release: () => {},
      };
    },
  } as unknown as pg.Pool;

  const automation = createSuiteAutomation({
    query: db, getPool: () => pool, now: () => now, env,
    getSuiteDetail: async (owner, id) => {
      const owned = suites.get(id);
      if (!owned || owned.owner !== owner) return null;
      return { suite: owned.suite, account: null, schedule: null, ciEnabled: tokens.has(id), executions: [] };
    },
    getSuiteExecution: async (owner, suite, id) => {
      const execution = executions.get(id);
      if (!execution || execution.owner !== owner || execution.execution.suiteId !== suite) return null;
      return execution.execution;
    },
    runSuite: async (owner, suite, input, trigger = "manual") => {
      assert.equal(locks.has(suite), false, "scheduler must commit and release its claim before launching");
      launches.push({ owner, suite, input, trigger });
      if (startError) throw startError;
      const execution: SuiteExecution = {
        id: `execution-${launches.length}`, suiteId: suite, suiteRevision: 1, createdAt: now, trigger,
        status: executionError ? "error" : "running", targetUrl: suites.get(suite)!.suite.targetUrl,
        snapshot: { name: suite, description: "", cases: suites.get(suite)!.suite.cases, fixtures: [], totalEnabled: 1 },
        ...(executionError && { error: executionError }),
      };
      executions.set(execution.id, { owner, execution });
      return execution;
    },
  });
  function addDue(id: string, owner = "alice", dueAt = now - 5 * 60 * 60_000) {
    addSuite(id, owner);
    schedules.set(id, { suite_id: id, owner_id: owner, interval_minutes: 60, next_run_at: new Date(dueAt) });
  }
  return {
    automation, addSuite, addDue, now, suites, schedules, tokens, launches, executions, env,
    setStartError: (error: unknown) => { startError = error; },
    setExecutionError: (error: string) => { executionError = error; },
    afterCommit: (callback: () => void) => { afterCommit = callback; },
  };
}

function triggerRequest(token?: string, body: unknown = { requestKey: "build-17" }, headers: Record<string, string> = {}) {
  return new Request("https://qa.example/api/regression-suites/one/trigger", {
    method: "POST", headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }), ...headers }, body: JSON.stringify(body),
  });
}

test("scheduler computes the first strictly future UTC slot without cadence drift or backlog", () => {
  const due = Date.UTC(2026, 11, 9, 9, 15);
  assert.equal(nextSuiteRunAt(due, 60, due), due + 60 * 60_000);
  assert.equal(nextSuiteRunAt(due, 60, due + 60 * 60_000), due + 120 * 60_000);
  assert.equal(nextSuiteRunAt(due, 60, due + 5 * 60 * 60_000 + 1), due + 6 * 60 * 60_000);
});

test("schedules require queue mode, owned active reviewed assertions and a saved target", async () => {
  const f = fixture();
  const suite = f.addSuite("one");
  for (const interval of [0, 59, 60.5, 10081, NaN]) await assert.rejects(f.automation.setSuiteSchedule("alice", "one", interval), AutomationError);
  await assert.rejects(f.automation.setSuiteSchedule("bob", "one", 60), /not found/);
  f.env.RUNNER_MODE = "inline";
  await assert.rejects(f.automation.setSuiteSchedule("alice", "one", 60), /queue/);
  delete f.env.RUNNER_MODE;
  suite.archived = true;
  await assert.rejects(f.automation.setSuiteSchedule("alice", "one", 60), (error: unknown) => error instanceof AutomationError && error.status === 409);
  suite.archived = false;
  suite.cases[0].enabled = false;
  await assert.rejects(f.automation.setSuiteSchedule("alice", "one", 60), /reviewed assertion/);
  suite.cases[0].enabled = true;
  suite.targetUrl = "";
  await assert.rejects(f.automation.setSuiteSchedule("alice", "one", 60), /target URL/);
  suite.targetUrl = "https://app.example";
  assert.deepEqual(await f.automation.setSuiteSchedule("alice", "one", 60), { intervalMinutes: 60, nextRunAt: f.now + 60 * 60_000 });
  await f.automation.deleteSuiteSchedule("alice", "one");
  await f.automation.dispatchDueSuites();
  assert.equal(f.launches.length, 0);
});

test("each scheduler tick is bounded and concurrent workers cannot duplicate a due slot", async () => {
  const f = fixture();
  for (let i = 0; i < 12; i++) f.addDue(`suite-${i}`);
  await f.automation.dispatchDueSuites();
  assert.equal(f.launches.length, 5);
  await Promise.all([f.automation.dispatchDueSuites(), f.automation.dispatchDueSuites()]);
  assert.equal(f.launches.length, 12);
  assert.equal(new Set(f.launches.map((launch) => launch.input.requestKey)).size, 12);
  for (const schedule of f.schedules.values()) {
    assert.equal(schedule.next_run_at.getTime(), f.now + 60 * 60_000);
    assert.ok(schedule.last_execution_id);
    assert.equal(schedule.last_error, null);
  }
  await f.automation.dispatchDueSuites();
  assert.equal(f.launches.length, 12);
});

test("paused and archived schedules and aborted dispatches cannot launch", async () => {
  const f = fixture();
  f.addDue("one");
  f.addDue("archived");
  f.suites.get("archived")!.suite.archived = true;
  await f.automation.dispatchDueSuites(AbortSignal.abort());
  assert.equal(f.schedules.get("one")!.last_attempt_at, undefined);
  f.afterCommit(() => { f.schedules.delete("one"); });
  await f.automation.dispatchDueSuites();
  assert.equal(f.launches.length, 0);
});

test("scheduled quota failures and failed executions remain explicit and do not retry the missed slot", async () => {
  const f = fixture();
  f.addDue("one");
  f.setStartError(new SuiteError("Daily run limit reached.", 429));
  await f.automation.dispatchDueSuites();
  assert.match(f.schedules.get("one")!.last_error!, /429: Daily run limit/);
  assert.equal(f.schedules.get("one")!.last_execution_id, null);
  await f.automation.dispatchDueSuites();
  assert.equal(f.launches.length, 1);
  const failed = fixture();
  failed.addDue("one");
  failed.setExecutionError("Worker capacity exhausted.");
  await failed.automation.dispatchDueSuites();
  assert.equal(failed.schedules.get("one")!.last_error, "Worker capacity exhausted.");
  assert.equal(failed.schedules.get("one")!.last_execution_id, "execution-1");
});

test("CI tokens are hash-only, suite and owner scoped, rotated, revoked and disabled on archive", async () => {
  const f = fixture();
  f.addSuite("one");
  f.addSuite("two", "bob");
  const token = await f.automation.createSuiteCiToken("alice", "one");
  assert.match(token, /^qa_suite_[A-Za-z0-9_-]{43}$/);
  assert.equal(f.tokens.get("one")!.hash, createHash("sha256").update(token).digest("hex"));
  assert.deepEqual(await f.automation.verifySuiteCiToken("one", `Bearer ${token}`), { ownerId: "alice", suiteId: "one" });
  await assert.rejects(f.automation.verifySuiteCiToken("two", `Bearer ${token}`), /valid suite Bearer token/);
  await assert.rejects(f.automation.createSuiteCiToken("bob", "one"), /not found/);
  await assert.rejects(f.automation.revokeSuiteCiToken("bob", "one"), /not found/);
  const rotated = await f.automation.createSuiteCiToken("alice", "one");
  assert.notEqual(rotated, token);
  await assert.rejects(f.automation.verifySuiteCiToken("one", `Bearer ${token}`), /valid suite Bearer token/);
  f.suites.get("one")!.suite.archived = true;
  await assert.rejects(f.automation.verifySuiteCiToken("one", `Bearer ${rotated}`), /valid suite Bearer token/);
  await assert.rejects(f.automation.createSuiteCiToken("alice", "one"), /not found/);
  f.suites.get("one")!.suite.archived = false;
  await f.automation.revokeSuiteCiToken("alice", "one");
  await assert.rejects(f.automation.verifySuiteCiToken("one", `Bearer ${rotated}`), /valid suite Bearer token/);
});

test("trigger API requires Bearer auth, rejects raw credentials and fixtures, and binds idempotency headers", async () => {
  const f = fixture();
  f.addSuite("one");
  const token = await f.automation.createSuiteCiToken("alice", "one");
  const missingToken = await f.automation.handleSuiteTrigger(triggerRequest(undefined, {}, { cookie: "session=valid-cookie" }), "one");
  assert.equal(missingToken.status, 401);
  for (const body of [{ requestKey: "a", credentials: { password: "private" } }, { requestKey: "b", fixtures: [] }, { requestKey: "c", options: {} }]) {
    assert.equal((await f.automation.handleSuiteTrigger(triggerRequest(token, body), "one")).status, 400);
  }
  assert.equal((await f.automation.handleSuiteTrigger(triggerRequest(token, {}, { "content-type": "text/plain" }), "one")).status, 415);
  assert.equal((await f.automation.handleSuiteTrigger(triggerRequest(token, { requestKey: "body" }, { "idempotency-key": "header" }), "one")).status, 400);
  assert.equal(f.launches.length, 0);
  const result = await f.automation.handleSuiteTrigger(triggerRequest(token, { caseIds: ["case-one"], targetUrl: "https://preview.example" }, { "idempotency-key": "ci-build-42" }), "one");
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(f.launches[0], { owner: "alice", suite: "one", input: { requestKey: "ci-build-42", caseIds: ["case-one"], targetUrl: "https://preview.example" }, trigger: "ci" });
});

test("CI polling only exposes the token's suite executions and failures never echo secrets", async () => {
  const f = fixture();
  f.addSuite("one");
  f.addSuite("two", "bob");
  const token = await f.automation.createSuiteCiToken("alice", "one");
  const otherToken = await f.automation.createSuiteCiToken("bob", "two");
  await f.automation.handleSuiteTrigger(triggerRequest(token), "one");
  const poll = (authorization: string, executionId = "execution-1") => new Request(`https://qa.example/api/regression-suites/one/trigger?executionId=${executionId}`, { headers: { authorization } });
  const response = await f.automation.handleSuiteTrigger(poll(`Bearer ${token}`), "one");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).execution.id, "execution-1");
  assert.equal((await f.automation.handleSuiteTrigger(poll(`Bearer ${otherToken}`), "one")).status, 401);
  assert.equal((await f.automation.handleSuiteTrigger(poll(`Bearer ${otherToken}`), "two")).status, 404);
  f.setStartError(new Error(`database connection contained ${token} and private-password`));
  const failed = await f.automation.handleSuiteTrigger(triggerRequest(token), "one");
  assert.equal(failed.status, 500);
  const errorBody = await failed.text();
  assert.ok(!errorBody.includes(token));
  assert.ok(!errorBody.includes("private-password"));
  await f.automation.revokeSuiteCiToken("alice", "one");
  assert.equal((await f.automation.handleSuiteTrigger(poll(`Bearer ${token}`), "one")).status, 401);
});
