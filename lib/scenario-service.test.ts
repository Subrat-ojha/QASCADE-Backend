import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type pg from "pg";
import type { ScenarioCandidate, ScenarioDiscovery } from "./scenario-types";
import type { RegressionSuite } from "./suite-types";
import type { Session } from "./types";

test("owned discovery lifecycle reserves jobs once, freezes validation and promotes disabled drafts atomically", async () => {
  const runtime = globalThis as typeof globalThis & { __qaPool?: pg.Pool };
  const oldPool = runtime.__qaPool;
  const keys = ["DATA_DIR", "RUNNER_MODE", "LLM_API_KEY", "CREDENTIALS_KEY", "ALLOW_PRIVATE_TARGETS", "MAX_RUNS_PER_DAY", "MAX_ACTIVE_RUNS"] as const;
  const oldEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const root = await mkdtemp(path.join(os.tmpdir(), "scenario-service-"));
  Object.assign(process.env, { DATA_DIR: root, RUNNER_MODE: "queue", LLM_API_KEY: "isolated-model-key", CREDENTIALS_KEY: "isolated-scenario-credentials-key", ALLOW_PRIVATE_TARGETS: "false", MAX_RUNS_PER_DAY: "100", MAX_ACTIVE_RUNS: "20" });
  const discoveries = new Map<string, ScenarioDiscovery>();
  const requests = new Map<string, { signature: string; payload: { discoveryId: string; validationId?: string; suiteId?: string } }>();
  const sessions = new Map<string, Session>();
  const suites = new Map<string, { owner: string; payload: RegressionSuite }>();
  const secrets = new Map<string, string>();
  const copy = <T,>(value: T): T => structuredClone(value);
  const rows = (values: unknown[]) => ({ rows: copy(values), rowCount: values.length });
  const fakeQuery = async (sql: string, values: unknown[] = []) => {
    const [id, owner] = values as [string, string];
    if (sql.includes("pg_advisory_xact_lock")) return rows([]);
    if (sql.startsWith("select signature,payload")) {
      const found = requests.get(JSON.stringify(values));
      return rows(found ? [found] : []);
    }
    if (sql.startsWith("insert into qa_scenario_discovery_requests")) {
      requests.set(JSON.stringify(values.slice(0, 3)), { signature: values[4] as string, payload: JSON.parse(values[5] as string) });
      return rows([]);
    }
    if (sql.startsWith("select payload from qa_scenario_discoveries")) {
      if (sql.includes("where owner_id = $1")) return rows([...discoveries.values()].filter((item) => item.ownerId === id).map((payload) => ({ payload })));
      const found = discoveries.get(id);
      return rows(found && (!sql.includes("owner_id = $2") || found.ownerId === owner) ? [{ payload: found }] : []);
    }
    if (sql.startsWith("insert into qa_scenario_discoveries")) { discoveries.set(id, JSON.parse(values[4] as string)); return rows([]); }
    if (sql.startsWith("update qa_scenario_discoveries")) {
      const current = discoveries.get(id);
      if (!current || current.ownerId !== owner) return rows([]);
      if (sql.includes("jsonb_set")) current.sessionId = values[2] as string;
      else discoveries.set(id, JSON.parse(values[5] as string));
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("select payload from qa_regression_suites")) {
      const found = suites.get(id);
      return rows(found?.owner === owner ? [{ payload: found.payload }] : []);
    }
    if (sql.startsWith("update qa_regression_suites")) {
      const found = suites.get(id);
      if (found?.owner !== owner) return rows([]);
      found.payload = JSON.parse(values[3] as string);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("select payload, status, owner_id from qa_sessions")) {
      const found = sessions.get(id);
      return rows(found && (!sql.includes("owner_id = $2") || found.ownerId === owner) ? [{ payload: found, status: found.status, owner_id: found.ownerId }] : []);
    }
    if (sql.startsWith("select id from qa_sessions")) {
      const found = [...sessions.values()].find((session) => session.ownerId === id && !session.parentId && (sql.includes("scenarioDiscoveryId") ? session.scenarioDiscoveryId === owner : session.executionPlan?.kind === "scenario-discovery" && session.executionPlan.sourceId === owner));
      return rows(found ? [{ id: found.id }] : []);
    }
    if (sql.includes("runs_today")) return rows([{ runs_today: sessions.size, active_runs: [...sessions.values()].filter((session) => session.ownerId === id && session.status === "running").length }]);
    if (sql.includes("insert into qa_sessions")) { const session = JSON.parse(values[12] as string) as Session; sessions.set(session.id, session); return { rows: [], rowCount: 1 }; }
    if (sql.includes("insert into qa_run_credentials")) { secrets.set(id, values[2] as string); return rows([]); }
    if (sql.includes("delete from qa_run_credentials")) { secrets.delete(id); return rows([]); }
    if (sql.includes("insert into qa_jobs") || sql.startsWith("update qa_jobs") || sql.startsWith("update qa_sessions set cancel_requested")) return rows([]);
    if (sql.startsWith("select status from qa_sessions")) {
      const found = sessions.get(id);
      return rows(found && (!owner || found.ownerId === owner) ? [{ status: found.status }] : []);
    }
    if (sql.includes("count(*) filter (where status = 'running')")) return rows([{ active: 0 }]);
    throw new Error(`Unexpected isolated database operation: ${sql}`);
  };
  let tail = Promise.resolve();
  runtime.__qaPool = {
    query: fakeQuery,
    connect: async () => {
      let release = () => {};
      let snapshot: { discoveries: typeof discoveries; requests: typeof requests; suites: typeof suites };
      return { release() {}, query: async (sql: string, values: unknown[] = []) => {
        if (sql === "begin") {
          const previous = tail;
          const gate = Promise.withResolvers<void>();
          tail = gate.promise;
          release = gate.resolve;
          await previous;
          snapshot = { discoveries: copy(discoveries), requests: copy(requests), suites: copy(suites) };
          return rows([]);
        }
        if (sql === "commit" || sql === "rollback") {
          if (sql === "rollback") {
            discoveries.clear(); for (const [key, value] of snapshot.discoveries) discoveries.set(key, value);
            requests.clear(); for (const [key, value] of snapshot.requests) requests.set(key, value);
            suites.clear(); for (const [key, value] of snapshot.suites) suites.set(key, value);
          }
          release(); return rows([]);
        }
        return fakeQuery(sql, values);
      } };
    },
  } as unknown as pg.Pool;
  try {
    // Queue mode and artifact paths are captured on import; load only after isolating the environment.
    const service = await import("./scenario-service");
    const input = { requestKey: "create", config: { targetUrl: "https://93.184.216.34/", allowLogin: true }, credentials: { username: "tester", password: "private-discovery-password" } };
    const [first, repeated] = await Promise.all([service.createScenarioDiscovery("owner", input), service.createScenarioDiscovery("owner", input)]);
    assert.equal(first.id, repeated.id);
    assert.equal(sessions.size, 1);
    assert.ok(first.sessionId);
    assert.ok(!JSON.stringify([...discoveries.values(), ...requests.values(), ...sessions.values()]).includes("private-discovery-password"));
    assert.ok(!secrets.get(first.sessionId!)!.includes("private-discovery-password"));
    assert.equal(await service.getScenarioDiscovery("intruder", first.id), null);
    assert.deepEqual(await service.listScenarioDiscoveries("intruder"), []);
    await assert.rejects(() => service.updateScenarioCandidates("intruder", first.id, { revision: first.revision, candidates: [] }), /not found/);
    await assert.rejects(() => service.stopScenarioDiscovery("intruder", first.id), /not found/);
    await assert.rejects(() => service.createScenarioDiscovery("owner", { ...input, config: { ...input.config, goal: "Another goal" } }), /requestKey/);

    const candidate: ScenarioCandidate = { id: "SC-123456abcdef", revision: 1, status: "suggested", title: "Reject an invalid amount", preconditions: "An authorized test account is available", steps: ["Open the amount form", "Enter a negative amount"], expectedResult: "The invalid amount is rejected without consuming quota", oracle: "requirements", role: first.config.role, evidenceStateIds: [], sourceKind: "hypothesis", rationale: "Unvisited negative variant", history: [], fingerprint: "", change: "new" };
    await assert.rejects(() => service.updateScenarioCandidates("owner", first.id, { revision: first.revision, candidates: [{ ...candidate, status: "reviewed", oracle: "user" }] }), /exploration to end/);
    await service.saveExploration({ ...first, status: "complete", completeness: "budget_limited", candidates: [candidate], stopReason: "Action budget exhausted" });
    sessions.get(first.sessionId!)!.status = "complete";
    let discovery = (await service.getScenarioDiscovery("owner", first.id))!;
    discovery = await service.updateScenarioCandidates("owner", first.id, { revision: discovery.revision, candidates: [{ ...candidate, status: "reviewed", oracle: "user" }] });
    await assert.rejects(() => service.updateScenarioCandidates("owner", first.id, { revision: 1, candidates: [{ ...candidate, status: "rejected" }] }), /changed/);
    const validationInput = { requestKey: "validation", revision: discovery.revision, candidateIds: [candidate.id] };
    await assert.rejects(() => service.validateScenarioCandidates("intruder", first.id, validationInput), /not found/);
    const attempt = await service.validateScenarioCandidates("owner", first.id, validationInput);
    const repeatedAttempt = await service.validateScenarioCandidates("owner", first.id, validationInput);
    assert.equal(repeatedAttempt.validation.id, attempt.validation.id);
    assert.equal(sessions.size, 2);
    assert.ok(!secrets.has(attempt.validation.sessionId!));
    const validationSession = sessions.get(attempt.validation.sessionId!)!;
    assert.equal(validationSession.executionPlan?.tests[0].id, candidate.id);
    assert.deepEqual(validationSession.executionPlan?.discoveryPolicy, discovery.config);
    discovery = await service.updateScenarioCandidates("owner", first.id, { revision: repeatedAttempt.discovery.revision, candidates: [{ ...attempt.discovery.candidates[0], expectedResult: "The exact invalid amount leaves quota unchanged", status: "reviewed" }] });
    assert.equal(discovery.validations[0].candidates[0].definition.expectedResult, candidate.expectedResult);
    assert.ok(validationSession.prompt.includes(candidate.expectedResult));
    assert.ok(!validationSession.prompt.includes(discovery.candidates[0].expectedResult));
    await assert.rejects(() => service.validateScenarioCandidates("owner", first.id, { requestKey: "overlap", revision: discovery.revision, candidateIds: [candidate.id] }), /active validation/);

    validationSession.status = "complete";
    validationSession.workers = [{ id: "child", name: "Check", status: "complete", bugs: 0, testCases: [{ id: candidate.id, title: candidate.title, status: "passed", notes: "Unsubstantiated pass" }] }];
    sessions.set("child", { id: "child", parentId: validationSession.id, ownerId: "owner", prompt: "", status: "complete", createdAt: 1, events: [], bugs: [], videos: [], testCases: validationSession.workers[0].testCases });
    discovery = (await service.getScenarioDiscovery("owner", first.id))!;
    assert.equal(discovery.validations[0].results![0].status, "inconclusive");
    sessions.get("child")!.events.push({ type: "step", at: 2, label: "Later follow-up evidence", ok: true, screenshot: "later.png" });
    assert.equal((await service.getScenarioDiscovery("owner", first.id))!.validations[0].results![0].status, "inconclusive");
    const retry = await service.validateScenarioCandidates("owner", first.id, { requestKey: "validation-retry", revision: discovery.revision, candidateIds: [candidate.id], credentials: { username: "tester", password: "resupplied-validation-password" } });
    assert.equal(retry.discovery.validations.length, 2);
    assert.equal(retry.validation.candidates[0].definition.expectedResult, discovery.candidates[0].expectedResult);
    assert.ok(secrets.has(retry.validation.sessionId!));
    assert.ok(!secrets.get(retry.validation.sessionId!)!.includes("resupplied-validation-password"));
    sessions.get(retry.validation.sessionId!)!.status = "stopped";
    discovery = (await service.getScenarioDiscovery("owner", first.id))!;
    assert.equal(discovery.validations[0].results![0].status, "inconclusive");
    assert.equal(discovery.validations[1].results![0].status, "not_recorded");
    suites.set("suite", { owner: "owner", payload: { id: "suite", name: "Regressions", description: "", tags: [], targetUrl: discovery.config.targetUrl, options: {}, cases: [], fixtures: [], revision: 1, createdAt: 1, updatedAt: 1, archived: false } });
    suites.set("foreign", { owner: "someone-else", payload: { ...suites.get("suite")!.payload, id: "foreign" } });
    const promote = { requestKey: "promote", revision: discovery.revision, candidateIds: [candidate.id], suiteId: "suite", suiteRevision: 1 };
    await assert.rejects(() => service.promoteScenarioCandidates("owner", first.id, { ...promote, requestKey: "foreign", suiteId: "foreign" }), /not found/);
    await assert.rejects(() => service.promoteScenarioCandidates("owner", first.id, { ...promote, requestKey: "stale-suite", suiteRevision: 9 }), /changed/);
    const promoted = await service.promoteScenarioCandidates("owner", first.id, promote);
    await service.promoteScenarioCandidates("owner", first.id, promote);
    const draft = suites.get("suite")!.payload.cases[0];
    assert.equal(suites.get("suite")!.payload.cases.length, 1);
    assert.equal(draft.enabled, false);
    assert.equal(draft.expectedResult, discovery.candidates[0].expectedResult);
    assert.deepEqual(draft.discoverySource, { discoveryId: first.id, candidateId: candidate.id, revision: discovery.candidates[0].revision, validationSessionId: retry.validation.sessionId });
    assert.ok(draft.tags.includes("unvalidated"));
    assert.equal(promoted.discovery.validations[0].candidates[0].definition.expectedResult, candidate.expectedResult);
    await assert.rejects(() => service.promoteScenarioCandidates("owner", first.id, { ...promote, requestKey: "second-promotion", revision: promoted.discovery.revision, suiteRevision: 2 }), /reviewed/);

    const next = await service.createScenarioDiscovery("owner", { requestKey: "rediscover", previousDiscoveryId: first.id, config: {} });
    await assert.rejects(() => service.createScenarioDiscovery("owner", { requestKey: "different-role", previousDiscoveryId: first.id, config: { role: "administrator" } }), /same target URL and role/);
    const stopped = await service.stopScenarioDiscovery("owner", next.id);
    await service.saveExploration({ ...next, status: "complete", candidates: [candidate] });
    let partial = (await service.getScenarioDiscovery("owner", stopped.id))!;
    assert.equal(partial.status, "stopped");
    assert.equal(partial.completeness, "cancelled");
    partial = await service.updateScenarioCandidates("owner", partial.id, { revision: partial.revision, candidates: [{ ...partial.candidates[0], status: "reviewed", oracle: "user", expectedResult: "Owner-reviewed outcome after stop" }] });
    await service.saveExploration({ ...next, status: "complete", candidates: [candidate], validations: [] });
    assert.equal((await service.getScenarioDiscovery("owner", next.id))!.candidates[0].expectedResult, "Owner-reviewed outcome after stop");

    const stale: ScenarioDiscovery = { ...copy(discoveries.get(next.id)!), id: "stale", sessionId: undefined, status: "queued", revision: 1, createdAt: Date.now() - 10 * 60_000, validations: [] };
    discoveries.set(stale.id, stale);
    const interrupted = (await service.getScenarioDiscovery("owner", stale.id))!;
    assert.equal(interrupted.status, "error");
    assert.match(interrupted.stopReason!, /partial/);
    const failedJob = { ...copy(discoveries.get(first.id)!), id: "failedjob", status: "running" as const, validations: [], candidates: [candidate] };
    const failedSession = { ...copy(sessions.get(first.sessionId!)!), id: "failedrun", status: "error" as const, scenarioDiscoveryId: "failedjob" };
    failedJob.sessionId = failedSession.id; discoveries.set(failedJob.id, failedJob); sessions.set(failedSession.id, failedSession);
    const failed = (await service.getScenarioDiscovery("owner", failedJob.id))!;
    assert.equal(failed.status, "error");
    assert.equal(failed.candidates[0].id, candidate.id);
    assert.match(failed.stopReason!, /partial/);
    const staleValidation = { ...copy(discoveries.get(first.id)!), id: "stalevalidation", validations: [{ ...copy(attempt.validation), id: "unlinkedattempt", sessionId: undefined, results: undefined, status: "starting" as const, createdAt: Date.now() - 10 * 60_000 }] };
    discoveries.set(staleValidation.id, staleValidation);
    const interruptedValidation = (await service.getScenarioDiscovery("owner", staleValidation.id))!.validations[0];
    assert.equal(interruptedValidation.status, "error");
    assert.equal(interruptedValidation.results![0].status, "not_recorded");
    assert.match(interruptedValidation.error!, /unverified/);

    await assert.rejects(() => service.scenarioRequest(new Request("https://local.test/api", { method: "POST", headers: { origin: "https://foreign.test" }, body: "{}" })), /Cross-origin/);
    await assert.rejects(() => service.scenarioRequest(new Request("https://local.test/api", { method: "POST", body: "x".repeat(512 * 1024 + 1) })), /512 KiB/);
    const response = service.scenarioFailure(new Error("private-discovery-password"));
    assert.equal(response.status, 500);
    assert.ok(!(await response.text()).includes("private-discovery-password"));
  } finally {
    runtime.__qaPool = oldPool;
    for (const key of keys) { if (oldEnv[key] === undefined) delete process.env[key]; else process.env[key] = oldEnv[key]; }
    await rm(root, { recursive: true, force: true });
  }
});
