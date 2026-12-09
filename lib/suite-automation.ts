import { createHash, randomBytes } from "node:crypto";
import { getPool, query } from "./db";
import { RunRequestError } from "./run-start";
import { getSuiteDetail, getSuiteExecution, runSuite, SuiteError } from "./suite-service";
import type { SuiteSchedule } from "./suite-types";

export class AutomationError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function automationFailure(error: unknown): Response {
  if (error instanceof AutomationError || error instanceof SuiteError || error instanceof RunRequestError) {
    return Response.json({ error: error.message }, { status: error.status, headers: { "Cache-Control": "no-store" } });
  }
  console.error("Suite automation failed", error instanceof Error ? error.name : "Unknown error");
  return Response.json({ error: "Suite automation is unavailable. Check the server configuration and database migration." }, { status: 500, headers: { "Cache-Control": "no-store" } });
}

/** Keep the original UTC cadence, skipping missed slots instead of replaying a backlog. */
export function nextSuiteRunAt(dueAt: number, intervalMinutes: number, now: number): number {
  const interval = intervalMinutes * 60_000;
  return dueAt + Math.max(1, Math.floor((now - dueAt) / interval) + 1) * interval;
}

type Dependencies = {
  query: typeof query;
  getPool: typeof getPool;
  getSuiteDetail: typeof getSuiteDetail;
  getSuiteExecution: typeof getSuiteExecution;
  runSuite: typeof runSuite;
  now: () => number;
  env: NodeJS.ProcessEnv;
};
type DueSchedule = { suite_id: string; owner_id: string; interval_minutes: number; next_run_at: Date };

export function createSuiteAutomation(overrides: Partial<Dependencies> = {}) {
  const deps: Dependencies = { query, getPool, getSuiteDetail, getSuiteExecution, runSuite, now: Date.now, env: process.env, ...overrides };

  async function setSuiteSchedule(ownerId: string, suiteId: string, intervalMinutes: number): Promise<SuiteSchedule> {
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 60 || intervalMinutes > 10080) throw new AutomationError("Schedule interval must be an integer from 60 to 10080 minutes.");
    if ((deps.env.RUNNER_MODE || "queue") !== "queue") throw new AutomationError("Schedules require RUNNER_MODE=queue and a running worker.", 409);
    const detail = await deps.getSuiteDetail(ownerId, suiteId);
    if (!detail) throw new AutomationError("Suite not found.", 404);
    const { suite } = detail;
    if (suite.archived) throw new AutomationError("Archived suites cannot be scheduled.", 409);
    if (!suite.targetUrl.trim() || !suite.cases.some((item) => item.enabled)) throw new AutomationError("Save a target URL and at least one enabled reviewed assertion before scheduling.", 409);
    const nextRunAt = deps.now() + intervalMinutes * 60_000;
    const result = await deps.query(
      `insert into qa_suite_schedules (suite_id, owner_id, interval_minutes, next_run_at)
       select id, owner_id, $3, $4 from qa_regression_suites
       where id = $1 and owner_id = $2 and archived = false and revision = $5
       on conflict (suite_id) do update set interval_minutes = excluded.interval_minutes,
         next_run_at = excluded.next_run_at, last_error = null, updated_at = now()
       where qa_suite_schedules.owner_id = excluded.owner_id
       returning suite_id`,
      [suiteId, ownerId, intervalMinutes, new Date(nextRunAt), suite.revision],
    );
    if (!result.rows.length) throw new AutomationError("The suite changed. Reload it before scheduling.", 409);
    return { intervalMinutes, nextRunAt };
  }

  async function deleteSuiteSchedule(ownerId: string, suiteId: string): Promise<void> {
    const owned = await deps.query("select id from qa_regression_suites where id = $1 and owner_id = $2", [suiteId, ownerId]);
    if (!owned.rows.length) throw new AutomationError("Suite not found.", 404);
    await deps.query("delete from qa_suite_schedules where suite_id = $1 and owner_id = $2", [suiteId, ownerId]);
  }

  async function createSuiteCiToken(ownerId: string, suiteId: string): Promise<string> {
    const token = `qa_suite_${randomBytes(32).toString("base64url")}`;
    const hash = createHash("sha256").update(token).digest("hex");
    const result = await deps.query(
      `insert into qa_suite_ci_tokens (suite_id, owner_id, token_hash)
       select id, owner_id, $3 from qa_regression_suites where id = $1 and owner_id = $2 and archived = false
       on conflict (suite_id) do update set token_hash = excluded.token_hash, created_at = now()
       where qa_suite_ci_tokens.owner_id = excluded.owner_id returning suite_id`,
      [suiteId, ownerId, hash],
    );
    if (!result.rows.length) throw new AutomationError("Active suite not found.", 404);
    return token;
  }

  async function revokeSuiteCiToken(ownerId: string, suiteId: string): Promise<void> {
    const owned = await deps.query("select id from qa_regression_suites where id = $1 and owner_id = $2", [suiteId, ownerId]);
    if (!owned.rows.length) throw new AutomationError("Suite not found.", 404);
    await deps.query("delete from qa_suite_ci_tokens where suite_id = $1 and owner_id = $2", [suiteId, ownerId]);
  }

  async function verifySuiteCiToken(suiteId: string, authorization: string | null): Promise<{ ownerId: string; suiteId: string }> {
    const match = /^Bearer (qa_suite_[A-Za-z0-9_-]{43})$/i.exec(authorization || "");
    if (!match) throw new AutomationError("A valid suite Bearer token is required.", 401);
    const hash = createHash("sha256").update(match[1]).digest("hex");
    const result = await deps.query<{ owner_id: string }>(
      `select token.owner_id from qa_suite_ci_tokens token
       join qa_regression_suites suite on suite.id = token.suite_id and suite.owner_id = token.owner_id
       where token.suite_id = $1 and token.token_hash = $2 and suite.archived = false`,
      [suiteId, hash],
    );
    if (!result.rows[0]) throw new AutomationError("A valid suite Bearer token is required.", 401);
    return { ownerId: result.rows[0].owner_id, suiteId };
  }

  async function handleSuiteTrigger(request: Request, suiteId: string): Promise<Response> {
    try {
      const { ownerId } = await verifySuiteCiToken(suiteId, request.headers.get("authorization"));
      let execution;
      if (request.method === "GET") {
        const executionId = new URL(request.url).searchParams.get("executionId");
        if (!executionId) throw new AutomationError("Provide executionId to poll a suite execution.");
        execution = await deps.getSuiteExecution(ownerId, suiteId, executionId);
        if (!execution) throw new AutomationError("Execution not found.", 404);
      } else if (request.method === "POST") {
        if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") throw new AutomationError("Use an application/json request body.", 415);
        let input: unknown;
        try { input = await request.json(); } catch { throw new AutomationError("Request body must be valid JSON."); }
        if (!input || typeof input !== "object" || Array.isArray(input)) throw new AutomationError("Request body must be an object.");
        if (Object.keys(input).some((key) => !["requestKey", "caseIds", "targetUrl"].includes(key))) throw new AutomationError("Allowed fields are requestKey, caseIds and targetUrl. CI uses only saved credentials and fixtures.");
        const record: Record<string, unknown> = {
          ...("requestKey" in input && { requestKey: input.requestKey }),
          ...("caseIds" in input && { caseIds: input.caseIds }),
          ...("targetUrl" in input && { targetUrl: input.targetUrl }),
        };
        const headerKey = request.headers.get("idempotency-key");
        if (headerKey !== null && record.requestKey !== undefined && headerKey !== record.requestKey) throw new AutomationError("requestKey and Idempotency-Key must match.");
        const requestKey = headerKey ?? record.requestKey;
        if (typeof requestKey !== "string" || !requestKey.trim() || requestKey.length > 120) throw new AutomationError("Provide requestKey or Idempotency-Key (1–120 characters).");
        execution = await deps.runSuite(ownerId, suiteId, { ...record, requestKey }, "ci");
      } else {
        throw new AutomationError("Method not allowed.", 405);
      }
      return Response.json({ execution }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) { return automationFailure(error); }
  }

  async function dispatchDueSuites(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted || (deps.env.RUNNER_MODE || "queue") !== "queue") return;
    const client = await deps.getPool().connect();
    const claimed: { row: DueSchedule; nextRunAt: number }[] = [];
    const attemptedAt = new Date(deps.now());
    try {
      signal?.throwIfAborted();
      await client.query("begin");
      const due = await client.query<DueSchedule>(
        `select schedule.suite_id, schedule.owner_id, schedule.interval_minutes, schedule.next_run_at
         from qa_suite_schedules schedule
         join qa_regression_suites suite on suite.id = schedule.suite_id and suite.owner_id = schedule.owner_id
         where schedule.next_run_at <= $1 and suite.archived = false
         order by schedule.next_run_at, schedule.suite_id limit 5 for update of schedule skip locked`,
        [attemptedAt],
      );
      for (const row of due.rows) {
        signal?.throwIfAborted();
        const nextRunAt = nextSuiteRunAt(new Date(row.next_run_at).getTime(), row.interval_minutes, attemptedAt.getTime());
        await client.query(
          `update qa_suite_schedules set next_run_at = $3, last_attempt_at = $4,
           last_execution_id = null, last_error = null, updated_at = now() where suite_id = $1 and owner_id = $2`,
          [row.suite_id, row.owner_id, new Date(nextRunAt), attemptedAt],
        );
        claimed.push({ row, nextRunAt });
      }
      signal?.throwIfAborted();
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      if (!signal?.aborted) throw error;
      return;
    } finally { client.release(); }

    for (const { row, nextRunAt } of claimed) {
      if (signal?.aborted) return;
      // Recheck after commit so a paused or archived schedule cannot launch from a stale claim.
      const active = await deps.query(
        `select schedule.suite_id from qa_suite_schedules schedule
         join qa_regression_suites suite on suite.id = schedule.suite_id and suite.owner_id = schedule.owner_id
         where schedule.suite_id = $1 and schedule.owner_id = $2 and schedule.next_run_at = $3
         and schedule.last_attempt_at = $4 and suite.archived = false`,
        [row.suite_id, row.owner_id, new Date(nextRunAt), attemptedAt],
      );
      if (!active.rows.length) continue;
      if (signal?.aborted) return;
      let executionId: string | null = null;
      let lastError: string | null = null;
      try {
        const dueUtc = new Date(row.next_run_at).toISOString();
        const requestKey = `schedule:${createHash("sha256").update(JSON.stringify([row.suite_id, dueUtc])).digest("hex")}`;
        const execution = await deps.runSuite(row.owner_id, row.suite_id, { requestKey }, "schedule");
        executionId = execution.id;
        if (execution.status === "error") lastError = execution.error || "The scheduled execution failed to start.";
      } catch (error) {
        if (!(error instanceof SuiteError) && !(error instanceof RunRequestError) && !(error instanceof AutomationError)) console.error("Scheduled suite launch failed", row.suite_id, error instanceof Error ? error.name : "Unknown error");
        lastError = error instanceof SuiteError || error instanceof RunRequestError || error instanceof AutomationError
          ? `${error.status}: ${error.message}` : "The scheduled execution could not start. Check the worker configuration and logs.";
      }
      if (signal?.aborted) return;
      await deps.query(
        `update qa_suite_schedules set last_execution_id = $3, last_error = $4, updated_at = now()
         where suite_id = $1 and owner_id = $2 and last_attempt_at = $5 and next_run_at = $6`,
        [row.suite_id, row.owner_id, executionId, lastError, attemptedAt, new Date(nextRunAt)],
      );
    }
  }

  return { setSuiteSchedule, deleteSuiteSchedule, createSuiteCiToken, revokeSuiteCiToken, verifySuiteCiToken, handleSuiteTrigger, dispatchDueSuites };
}

export const { setSuiteSchedule, deleteSuiteSchedule, createSuiteCiToken, revokeSuiteCiToken, verifySuiteCiToken, handleSuiteTrigger, dispatchDueSuites } = createSuiteAutomation();
