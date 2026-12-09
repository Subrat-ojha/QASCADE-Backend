import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type pg from "pg";
import type { RegressionSuite, SuiteExecution } from "./suite-types";
import type { Session } from "./types";

test("executions are idempotent, owner isolated, nonoverlapping and retry the original definitions and fixture bytes", async () => {
  const runtime = globalThis as typeof globalThis & { __qaPool?: pg.Pool };
  const oldPool = runtime.__qaPool;
  const keys = ["DATA_DIR", "RUNNER_MODE", "LLM_API_KEY", "CREDENTIALS_KEY", "ALLOW_PRIVATE_TARGETS", "MAX_RUNS_PER_DAY", "MAX_ACTIVE_RUNS"] as const;
  const oldEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const root = await mkdtemp(path.join(os.tmpdir(), "suite-service-"));
  Object.assign(process.env, { DATA_DIR: root, RUNNER_MODE: "queue", LLM_API_KEY: "isolated-model-key", CREDENTIALS_KEY: "isolated-suite-credentials-key", ALLOW_PRIVATE_TARGETS: "false", MAX_RUNS_PER_DAY: "10", MAX_ACTIVE_RUNS: "2" });
  const suites = new Map<string, { owner: string; suite: RegressionSuite }>();
  const executions = new Map<string, { owner: string; key: string; execution: SuiteExecution }>();
  const sessions = new Map<string, Session>();
  const ciphertexts = new Map<string, string>();
  const copy = <T,>(value: T): T => structuredClone(value);
  const fakeQuery = async (sql: string, values: unknown[] = []) => {
    if (["begin", "commit", "rollback"].includes(sql)) return { rows: [], rowCount: 0 };
    const [id, owner] = values as [string, string];
    if (sql.includes("select payload from qa_regression_suites")) {
      const saved = suites.get(id);
      return { rows: saved?.owner === owner ? [{ payload: copy(saved.suite) }] : [], rowCount: saved?.owner === owner ? 1 : 0 };
    }
    if (sql.includes("insert into qa_regression_suites")) {
      suites.set(id, { owner, suite: JSON.parse(values[3] as string) });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("update qa_regression_suites set revision")) {
      const saved = suites.get(id);
      if (!saved || saved.owner !== owner || saved.suite.revision !== values[4]) return { rows: [], rowCount: 0 };
      saved.suite = JSON.parse(values[3] as string);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("select revision,archived")) {
      const saved = suites.get(id);
      return { rows: saved?.owner === owner ? [{ revision: saved.suite.revision, archived: saved.suite.archived }] : [], rowCount: saved?.owner === owner ? 1 : 0 };
    }
    if (sql.includes("insert into qa_suite_credentials")) { ciphertexts.set(id, values[2] as string); return { rows: [], rowCount: 1 }; }
    if (sql.includes("select payload from qa_regression_suite_runs")) {
      const saved = sql.includes("request_key") ? [...executions.values()].find((entry) => entry.execution.suiteId === id && entry.owner === owner && entry.key === values[2]) : executions.get(id);
      const owned = saved && (sql.includes("request_key") || (saved.execution.suiteId === values[1] && saved.owner === values[2]));
      return { rows: owned ? [{ payload: copy(saved!.execution) }] : [], rowCount: owned ? 1 : 0 };
    }
    if (sql.includes("select e.id,e.status,e.created_at")) {
      const rows = [...executions.values()].filter((entry) => entry.owner === values[0] && entry.execution.suiteId === values[1]).flatMap(({ execution }) => {
        const linked = [...sessions.values()].find((session) => session.ownerId === values[0] && session.suiteRun?.executionId === execution.id);
        return ["starting", "running"].includes(execution.status) || linked?.status === "running" ? [{ id: execution.id, status: execution.status, created_at: new Date(execution.createdAt), session_id: linked?.id ?? null, session_status: linked?.status ?? null }] : [];
      });
      return { rows, rowCount: rows.length };
    }
    if (sql.includes("insert into qa_regression_suite_runs")) {
      executions.set(id, { owner: values[2] as string, key: values[3] as string, execution: JSON.parse(values[6] as string) });
      return { rows: [{ id }], rowCount: 1 };
    }
    if (sql.includes("update qa_regression_suite_runs")) {
      const saved = executions.get(id);
      if (!saved || saved.owner !== values[2] || saved.execution.suiteId !== values[1]) return { rows: [], rowCount: 0 };
      Object.assign(saved.execution, JSON.parse(values[4] as string));
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("select payload, status, owner_id from qa_sessions")) {
      const session = sessions.get(id);
      return { rows: session?.ownerId === owner ? [{ payload: copy(session), status: session.status, owner_id: owner }] : [], rowCount: session?.ownerId === owner ? 1 : 0 };
    }
    if (sql.includes("select id from qa_sessions")) {
      const session = [...sessions.values()].find((session) => session.ownerId === values[0] && session.suiteRun?.suiteId === values[1] && session.suiteRun?.executionId === values[2]);
      return { rows: session ? [{ id: session.id }] : [], rowCount: session ? 1 : 0 };
    }
    if (sql.includes("runs_today")) return { rows: [{ runs_today: sessions.size, active_runs: [...sessions.values()].filter((session) => session.status === "running").length }], rowCount: 1 };
    if (sql.includes("insert into qa_sessions")) { const session = JSON.parse(values[12] as string) as Session; sessions.set(session.id, session); return { rows: [], rowCount: 1 }; }
    if (sql.includes("insert into qa_run_credentials") || sql.includes("insert into qa_jobs")) return { rows: [], rowCount: 1 };
    throw new Error(`Unexpected isolated database operation: ${sql}`);
  };
  runtime.__qaPool = { query: fakeQuery, connect: async () => ({ query: fakeQuery, release() {} }) } as unknown as pg.Pool;
  try {
    // Queue mode and DATA_DIR are captured at module initialization; import only after isolating them.
    const { saveSuite, runSuite, getSuiteExecution, SuiteError, suiteRequest, suiteFailure } = await import("./suite-service");
    const definition = { id: "RS-123456abcdef", title: "Export preserves the amount", preconditions: "", steps: ["Upload baseline.txt", "Export the result"], expectedResult: "The amount remains 42", tags: [], enabled: true };
    const input = { name: "Export", targetUrl: "https://93.184.216.34/", cases: [definition, { ...definition, id: "RS-000000000001", title: "Second assertion" }], credentials: { username: "tester", password: "private-fixture-password" } };
    await assert.rejects(() => saveSuite("owner", null, { ...input, credentials: { username: "tester" } }), SuiteError);
    assert.equal(suites.size, 0);
    await assert.rejects(() => saveSuite("owner", null, { name: "Private target", targetUrl: "http://127.0.0.1/", cases: [] }), /blocked/);
    assert.equal(suites.size, 0);
    await assert.rejects(() => saveSuite("owner", null, input, [{ name: "baseline.txt", data: Buffer.from("one") }, { name: "BASELINE.TXT", data: Buffer.from("two") }]), /distinct portable/);
    assert.equal(suites.size, 0);
    const saved = await saveSuite("owner", null, input, [{ name: "baseline.txt", data: Buffer.from("amount=42") }]);
    assert.ok(!JSON.stringify(saved).includes("private-fixture-password"));
    assert.ok(!ciphertexts.get(saved.id)!.includes("private-fixture-password"));
    await assert.rejects(() => runSuite("owner", saved.id, { requestKey: "stale", revision: 99, credentials: null }), (error: unknown) => error instanceof SuiteError && error.status === 409);
    const first = await runSuite("owner", saved.id, { requestKey: "first", caseIds: [definition.id], credentials: null });
    assert.equal(first.snapshot.cases.length, 1);
    assert.equal(first.snapshot.totalEnabled, 2);
    const repeated = await runSuite("owner", saved.id, { requestKey: "first", credentials: null });
    assert.equal(repeated.id, first.id);
    assert.equal(repeated.sessionId, first.sessionId);
    assert.equal(sessions.size, 1);
    await assert.rejects(() => runSuite("owner", saved.id, { requestKey: "overlap", credentials: null }), (error: unknown) => error instanceof SuiteError && error.status === 409);
    assert.equal(await getSuiteExecution("intruder", saved.id, first.id), null);
    const parent = sessions.get(first.sessionId!)!;
    parent.status = "complete";
    parent.workers = [{ id: "worker", name: "Export", status: "complete", bugs: 1, testCases: [{ id: definition.id, title: definition.title, status: "failed", notes: "Export changed 42 to 0", bugIds: [1] }] }];
    const completed = (await getSuiteExecution("owner", saved.id, first.id))!;
    assert.equal(completed.result?.status, "failed");
    await saveSuite("owner", saved.id, { revision: saved.revision, cases: [{ ...definition, title: "Edited assertion", expectedResult: "New expectation" }] }, [{ name: "baseline.txt", data: Buffer.from("amount=99") }]);
    const retry = await runSuite("owner", saved.id, { requestKey: "retry", retryOf: first.id, credentials: null });
    assert.equal(retry.retryOf, first.id);
    assert.equal(retry.suiteRevision, first.suiteRevision);
    assert.deepEqual(retry.snapshot.cases, first.snapshot.cases);
    assert.deepEqual(retry.snapshot.fixtures, first.snapshot.fixtures);
    assert.equal(await readFile(path.join(root, "sessions", retry.sessionId!, "fixtures", "baseline.txt"), "utf8"), "amount=42");
    assert.equal((await getSuiteExecution("owner", saved.id, first.id))?.result?.status, "failed");
    await assert.rejects(() => suiteRequest(new Request("https://local.test/api", { method: "POST", headers: { origin: "https://foreign.test" }, body: "{}" })), (error: unknown) => error instanceof SuiteError && error.status === 403);
    const response = suiteFailure(new Error("secret-password"));
    assert.equal(response.status, 500);
    assert.ok(!(await response.text()).includes("secret-password"));
  } finally {
    runtime.__qaPool = oldPool;
    for (const key of keys) { if (oldEnv[key] === undefined) delete process.env[key]; else process.env[key] = oldEnv[key]; }
    await rm(root, { recursive: true, force: true });
  }
});
