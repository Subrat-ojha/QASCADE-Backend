import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PoolClient } from "pg";
import type { FixtureUpload } from "./agent";
import { parseCredentials } from "./credentials";
import { getPool, query } from "./db";
import { RunRequestError, startOwnedRun } from "./run-start";
import { checkTargetUrl } from "./safety";
import { getOwnedSession } from "./store";
import { encryptSuiteCredentials, getSuiteAccount, loadSuiteCredentials } from "./suite-secrets";
import { aggregateSuiteResult, importedCases, normalizeSuite, record, retryCases, revision, selectedCases, suitePrompt, suiteTarget, SuiteError } from "./suite-model";
import type { RegressionSuite, SuiteDetail, SuiteExecution, SuiteExecutionSummary, SuiteFixture, SuiteSummary } from "./suite-types";
import type { RunCredentials, Session } from "./types";
export { SuiteError } from "./suite-model";

const DATA_ROOT = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data");
const MAX_BYTES = 10 * 1024 * 1024;

async function transaction<T>(action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await action(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally { client.release(); }
}
async function ownedSuite(owner: string, id: string): Promise<RegressionSuite | null> {
  const result = await query<{ payload: RegressionSuite }>("select payload from qa_regression_suites where id = $1 and owner_id = $2", [id, owner]);
  return result.rows[0]?.payload ?? null;
}
function fixtureName(name: string): string {
  if (!name || name.length > 255 || name.startsWith(".") || /[\\/\x00-\x1f]/.test(name) || /[<>:"|?*]/.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw new SuiteError("Fixtures must have plain, portable file names.");
  return name;
}
async function persistFixtures(id: string, previous: SuiteFixture[], input: Record<string, unknown>, uploads: FixtureUpload[]): Promise<SuiteFixture[]> {
  const removed = input.removeFixtures ?? [];
  if (!Array.isArray(removed) || removed.some((name) => typeof name !== "string")) throw new SuiteError("removeFixtures must be an array of file names.");
  if (uploads.length > 5) throw new SuiteError("Attach at most 5 fixtures, each no larger than 10 MiB.");
  const result = new Map(previous.filter((file) => !removed.includes(file.name)).map((file) => [file.name.toLowerCase(), file]));
  const names = new Set<string>();
  for (const file of uploads) {
    fixtureName(file.name);
    if (names.has(file.name.toLowerCase())) throw new SuiteError("Each uploaded fixture must have a distinct portable file name.");
    names.add(file.name.toLowerCase());
    if (file.data.byteLength > MAX_BYTES) throw new SuiteError("Attach at most 5 fixtures, each no larger than 10 MiB.");
    result.set(file.name.toLowerCase(), { name: file.name, size: file.data.byteLength, blob: createHash("sha256").update(file.data).digest("hex") });
  }
  if (result.size > 5) throw new SuiteError("A suite or execution can contain at most 5 fixtures. Remove old fixtures before adding more.");
  if (uploads.length) {
    const dir = path.join(DATA_ROOT, "regression-suites", id, "blobs");
    await mkdir(dir, { recursive: true });
    for (const file of uploads) {
      const fixture = result.get(file.name.toLowerCase())!;
      try { await writeFile(path.join(dir, fixture.blob), file.data, { flag: "wx" }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    }
  }
  return [...result.values()];
}
async function executionFixtures(id: string, fixtures: SuiteFixture[]): Promise<FixtureUpload[]> {
  return Promise.all(fixtures.map(async (file) => {
    fixtureName(file.name);
    if (!/^[a-f0-9]{64}$/.test(file.blob)) throw new SuiteError("An execution fixture reference is invalid.", 409);
    let data: Buffer;
    try { data = await readFile(path.join(DATA_ROOT, "regression-suites", id, "blobs", file.blob)); }
    catch { throw new SuiteError("A saved fixture is unavailable. Restore its blob before retrying this snapshot.", 409); }
    if (data.length !== file.size || createHash("sha256").update(data).digest("hex") !== file.blob) throw new SuiteError("A saved fixture failed its integrity check.", 409);
    return { name: file.name, data };
  }));
}
async function credentialsFor(owner: string, id: string, value: unknown): Promise<RunCredentials | null> {
  if (value === undefined) return loadSuiteCredentials(owner, id);
  let credentials: RunCredentials | null;
  try { credentials = parseCredentials(value); }
  catch { throw new SuiteError("Test account details are invalid. Supply a username, password, and optional HTTP(S) login URL."); }
  if (value !== null && !credentials) throw new SuiteError("Supply an account object, or null to clear the account.");
  if (credentials?.loginUrl) {
    suiteTarget(credentials.loginUrl);
    const checked = await checkTargetUrl(credentials.loginUrl);
    if (!checked.ok) throw new SuiteError("The test account login URL is blocked by the target safety policy.");
  }
  return credentials;
}
export async function listSuites(owner: string): Promise<SuiteSummary[]> {
  const result = await query<{ summary: SuiteSummary }>(`select (payload - 'cases' - 'fixtures' - 'options' - 'createdAt') || jsonb_build_object('caseCount',jsonb_array_length(payload->'cases'),'enabledCount',(select count(*) from jsonb_array_elements(payload->'cases') c where c->>'enabled' = 'true')) as summary from qa_regression_suites where owner_id = $1 order by updated_at desc`, [owner]);
  return result.rows.map((row) => row.summary);
}
export async function saveSuite(owner: string, id: string | null, input: Record<string, unknown>, fixtures: FixtureUpload[] = []): Promise<RegressionSuite> {
  record(input);
  const suiteId = id ?? randomUUID().replaceAll("-", "");
  const previous = id ? await ownedSuite(owner, id) : null;
  if (id && !previous) throw new SuiteError("Regression suite not found.", 404);
  if (previous?.archived) throw new SuiteError("Archived suites cannot be edited.", 409);
  const suite = normalizeSuite(input, previous, suiteId);
  if (suite.targetUrl) {
    const checked = await checkTargetUrl(suite.targetUrl);
    if (!checked.ok) throw new SuiteError(`The default deployment is blocked: ${checked.reason}.`);
  }
  // Account parsing, URL safety and encryption must succeed before any suite mutation.
  const account = input.credentials === undefined ? undefined : await credentialsFor(owner, suiteId, input.credentials);
  let ciphertext: string | null | undefined;
  try { ciphertext = account === undefined ? undefined : account === null ? null : encryptSuiteCredentials(owner, suiteId, account); }
  catch { throw new SuiteError("Test account encryption is unavailable. Check the server credentials key.", 503); }
  suite.fixtures = await persistFixtures(suiteId, suite.fixtures, input, fixtures);
  await transaction(async (client) => {
    if (previous) {
      const changed = await client.query(`update qa_regression_suites set revision = $3, payload = $4::jsonb, updated_at = now() where id = $1 and owner_id = $2 and revision = $5 and archived = false`, [suiteId, owner, suite.revision, JSON.stringify(suite), previous.revision]);
      if (!changed.rowCount) throw new SuiteError("The suite changed. Reload before saving.", 409);
    } else {
      await client.query(`insert into qa_regression_suites (id,owner_id,revision,archived,payload) values ($1,$2,$3,false,$4::jsonb)`, [suiteId, owner, suite.revision, JSON.stringify(suite)]);
    }
    if (ciphertext === null) await client.query("delete from qa_suite_credentials where suite_id = $1 and owner_id = $2", [suiteId, owner]);
    else if (ciphertext !== undefined) await client.query(`insert into qa_suite_credentials (suite_id,owner_id,ciphertext) values ($1,$2,$3) on conflict (suite_id) do update set ciphertext = excluded.ciphertext, updated_at = now() where qa_suite_credentials.owner_id = $2`, [suiteId, owner, ciphertext]);
  });
  return suite;
}
export async function archiveSuite(owner: string, id: string, value: unknown): Promise<void> {
  const expected = revision(value);
  await transaction(async (client) => {
    const result = await client.query(`update qa_regression_suites set archived = true, revision = revision + 1, updated_at = now(), payload = payload || jsonb_build_object('archived',true,'revision',revision + 1,'updatedAt',$4::bigint) where id = $1 and owner_id = $2 and revision = $3 and archived = false`, [id, owner, expected, Date.now()]);
    if (!result.rowCount) {
      const exists = await client.query("select id from qa_regression_suites where id = $1 and owner_id = $2", [id, owner]);
      throw new SuiteError(exists.rowCount ? "The suite changed. Reload before archiving." : "Regression suite not found.", exists.rowCount ? 409 : 404);
    }
    await client.query("delete from qa_suite_schedules where suite_id = $1 and owner_id = $2", [id, owner]);
    await client.query("delete from qa_suite_ci_tokens where suite_id = $1 and owner_id = $2", [id, owner]);
  });
}
export async function importSuiteCases(owner: string, id: string, input: Record<string, unknown>): Promise<{ suite: RegressionSuite; imported: number; skipped: number }> {
  const suite = await ownedSuite(owner, id);
  if (!suite) throw new SuiteError("Regression suite not found.", 404);
  if (suite.archived) throw new SuiteError("Archived suites cannot be edited.", 409);
  if (revision(input.revision) !== suite.revision) throw new SuiteError("The suite changed. Reload before importing.", 409);
  if (typeof input.sessionId !== "string") throw new SuiteError("Choose a prior parent run to import.");
  const session = await getOwnedSession(input.sessionId, owner);
  if (!session) throw new SuiteError("Source run not found.", 404);
  const imported = importedCases(suite, session, input.caseIds);
  const updated = { ...suite, cases: imported.cases, revision: suite.revision + 1, updatedAt: Date.now() };
  const result = await query(`update qa_regression_suites set revision = $3, payload = $4::jsonb, updated_at = now() where id = $1 and owner_id = $2 and revision = $5 and archived = false`, [id, owner, updated.revision, JSON.stringify(updated), suite.revision]);
  if (!result.rowCount) throw new SuiteError("The suite changed. Reload before importing.", 409);
  return { suite: updated, imported: imported.imported, skipped: imported.skipped };
}

async function linkedSession(owner: string, execution: SuiteExecution): Promise<Session | null> {
  if (execution.sessionId) {
    const session = await getOwnedSession(execution.sessionId, owner);
    if (session?.suiteRun?.suiteId === execution.suiteId && session.suiteRun.executionId === execution.id) return session;
  }
  const found = await query<{ id: string }>(`select id from qa_sessions where owner_id = $1 and parent_id is null and payload->'suiteRun'->>'suiteId' = $2 and payload->'suiteRun'->>'executionId' = $3 order by created_at asc limit 1`, [owner, execution.suiteId, execution.id]);
  return found.rows[0] ? getOwnedSession(found.rows[0].id, owner) : null;
}
async function reconcileExecution(owner: string, execution: SuiteExecution): Promise<SuiteExecution> {
  // Terminal evidence is a durable result, not a view of a worker reopened by later guidance.
  if (execution.result && execution.sessionId && !["starting", "running"].includes(execution.status)) return execution;
  const session = await linkedSession(owner, execution);
  if (session) {
    execution = { ...execution, sessionId: session.id, status: session.status === "running" ? "running" : session.status === "complete" ? "complete" : session.status };
  } else if (execution.status === "starting" && Date.now() - execution.createdAt > 5 * 60_000) {
    execution = { ...execution, status: "error", error: "Startup was interrupted before a run could be linked. Use a new request key to start a new execution." };
  } else if (execution.sessionId) {
    execution = { ...execution, status: "error", error: "The linked run is unavailable; coverage cannot be verified." };
  }
  execution = { ...execution, result: aggregateSuiteResult(execution, session) };
  await query(`update qa_regression_suite_runs set status = $4, payload = payload || $5::jsonb where id = $1 and suite_id = $2 and owner_id = $3 and (status in ('starting','running') or payload->'result' is null or payload->>'sessionId' is null)`, [execution.id, execution.suiteId, owner, execution.status, JSON.stringify({ status: execution.status, ...(execution.sessionId && { sessionId: execution.sessionId }), ...(execution.error && { error: execution.error }), result: execution.result })]);
  return execution;
}
export async function getSuiteExecution(owner: string, suiteId: string, runId: string): Promise<SuiteExecution | null> {
  const result = await query<{ payload: SuiteExecution }>("select payload from qa_regression_suite_runs where id = $1 and suite_id = $2 and owner_id = $3", [runId, suiteId, owner]);
  return result.rows[0] ? reconcileExecution(owner, result.rows[0].payload) : null;
}
export async function listSuiteExecutions(owner: string, suiteId: string): Promise<SuiteExecutionSummary[]> {
  // Only case identities and tracked worker assertions are needed for the bounded history list.
  const result = await query<{ execution: SuiteExecution; session: Session | null }>(`select (e.payload - 'snapshot' - 'result') || jsonb_build_object('result',case when e.payload->'result' is null then null else jsonb_build_object('status',e.payload->'result'->>'status') end,'snapshot',jsonb_build_object('cases',(select coalesce(jsonb_agg(jsonb_build_object('id',c->>'id','title',c->>'title')),'[]'::jsonb) from jsonb_array_elements(e.payload->'snapshot'->'cases') c))) as execution,
    case when s.id is null then null else jsonb_build_object('id',s.id,'status',s.status,'workers',(select coalesce(jsonb_agg(jsonb_build_object('id',w->>'id','testCases',w->'testCases')),'[]'::jsonb) from jsonb_array_elements(coalesce(s.payload->'workers','[]'::jsonb)) w)) end as session
    from qa_regression_suite_runs e left join lateral (select id,status,payload from qa_sessions where owner_id = $1 and parent_id is null and payload->'suiteRun'->>'suiteId' = e.suite_id and payload->'suiteRun'->>'executionId' = e.id order by created_at asc limit 1) s on true
    where e.owner_id = $1 and e.suite_id = $2 order by e.created_at desc limit 20`, [owner, suiteId]);
  return Promise.all(result.rows.map(async ({ execution, session }) => {
    const { snapshot, result: _result, ...summary } = execution;
    const status = session?.status ?? (execution.status === "starting" && Date.now() - execution.createdAt > 5 * 60_000 ? "error" : execution.status);
    const current = { ...execution, status };
    const frozen = execution.result && execution.sessionId && !["starting", "running"].includes(execution.status);
    const observed = aggregateSuiteResult(current, session);
    if (!frozen && session && session.status !== "running") {
      await query(`update qa_regression_suite_runs set status = $4, payload = payload || $5::jsonb where id = $1 and suite_id = $2 and owner_id = $3 and status in ('starting','running')`, [execution.id, suiteId, owner, status, JSON.stringify({ status, sessionId: session.id, result: observed })]);
    }
    return { ...summary, status: frozen ? execution.status : status, ...(session && { sessionId: session.id }), caseCount: snapshot.cases.length, result: frozen ? execution.result!.status : observed.status };
  }));
}
export async function getSuiteDetail(owner: string, id: string): Promise<SuiteDetail | null> {
  const suite = await ownedSuite(owner, id);
  if (!suite) return null;
  const [account, schedules, tokens, executions] = await Promise.all([
    getSuiteAccount(owner, id),
    query<{ interval_minutes: number; next_run_at: Date; last_attempt_at: Date | null; last_execution_id: string | null; last_error: string | null }>("select interval_minutes,next_run_at,last_attempt_at,last_execution_id,last_error from qa_suite_schedules where suite_id = $1 and owner_id = $2", [id, owner]),
    query("select suite_id from qa_suite_ci_tokens where suite_id = $1 and owner_id = $2", [id, owner]), listSuiteExecutions(owner, id),
  ]);
  const schedule = schedules.rows[0];
  return { suite, account, ciEnabled: !!tokens.rowCount, executions, schedule: schedule ? { intervalMinutes: schedule.interval_minutes, nextRunAt: schedule.next_run_at.getTime(), ...(schedule.last_attempt_at && { lastAttemptAt: schedule.last_attempt_at.getTime() }), ...(schedule.last_execution_id && { lastExecutionId: schedule.last_execution_id }), ...(schedule.last_error && { lastError: schedule.last_error }) } : null };
}
export async function runSuite(owner: string, id: string, input: Record<string, unknown>, trigger: SuiteExecution["trigger"] = "manual", fixtures: FixtureUpload[] = []): Promise<SuiteExecution> {
  if (typeof input.requestKey !== "string" || !input.requestKey.trim() || input.requestKey.length > 120) throw new SuiteError("requestKey must contain 1–120 characters.");
  const existing = await query<{ payload: SuiteExecution }>("select payload from qa_regression_suite_runs where suite_id = $1 and owner_id = $2 and request_key = $3", [id, owner, input.requestKey]);
  if (existing.rows[0]) return reconcileExecution(owner, existing.rows[0].payload);
  const suite = await ownedSuite(owner, id);
  if (!suite) throw new SuiteError("Regression suite not found.", 404);
  if (suite.archived) throw new SuiteError("Archived suites cannot run.", 409);
  let original: SuiteExecution | null = null;
  if (input.retryOf !== undefined) {
    if (typeof input.retryOf !== "string") throw new SuiteError("retryOf must identify an execution of this suite.");
    original = await getSuiteExecution(owner, id, input.retryOf);
    if (!original) throw new SuiteError("Original suite execution not found.", 404);
    if (input.caseIds !== undefined || input.targetUrl !== undefined || fixtures.length || input.removeFixtures !== undefined) throw new SuiteError("Retries use the original target, failed/blocked cases, and immutable fixtures.");
  } else if (trigger === "retry") throw new SuiteError("A retry needs retryOf.");
  if (!original && input.revision !== undefined && (typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision !== suite.revision)) throw new SuiteError("The suite changed. Reload and review its cases before running.", 409);
  const cases = original ? retryCases(original) : selectedCases(suite, input.caseIds);
  const targetUrl = original?.targetUrl ?? suiteTarget(input.targetUrl ?? suite.targetUrl);
  const credentials = await credentialsFor(owner, id, input.credentials);
  const execution: SuiteExecution = {
    id: randomUUID().replaceAll("-", ""), suiteId: id, suiteRevision: original?.suiteRevision ?? suite.revision,
    createdAt: Date.now(), trigger: original ? "retry" : trigger, status: "starting", targetUrl,
    snapshot: { name: original?.snapshot.name ?? suite.name, description: original?.snapshot.description ?? suite.description, cases,
      fixtures: original?.snapshot.fixtures ?? await persistFixtures(id, suite.fixtures, input, fixtures), totalEnabled: original?.snapshot.totalEnabled ?? suite.cases.filter((item) => item.enabled).length },
    ...(original && { retryOf: original.id }),
  };
  const reserved = await transaction(async (client) => {
    // A suite-row lock serializes archive/edit against execution reservation, not startup.
    const current = await client.query<{ revision: number; archived: boolean }>("select revision,archived from qa_regression_suites where id = $1 and owner_id = $2 for update", [id, owner]);
    const duplicate = await client.query<{ payload: SuiteExecution }>("select payload from qa_regression_suite_runs where suite_id = $1 and owner_id = $2 and request_key = $3", [id, owner, input.requestKey]);
    if (duplicate.rows[0]) return duplicate.rows[0].payload;
    if (!current.rows[0]) throw new SuiteError("Regression suite not found.", 404);
    if (current.rows[0].archived) throw new SuiteError("Archived suites cannot run.", 409);
    if (!original && current.rows[0].revision !== suite.revision) throw new SuiteError("The suite changed. Reload before running.", 409);
    const active = await client.query<{ id: string; status: string; created_at: Date; session_id: string | null; session_status: string | null }>(`select e.id,e.status,e.created_at,s.id as session_id,s.status as session_status from qa_regression_suite_runs e left join lateral (select id,status from qa_sessions where owner_id = $1 and parent_id is null and payload->'suiteRun'->>'suiteId' = e.suite_id and payload->'suiteRun'->>'executionId' = e.id order by created_at asc limit 1) s on true where e.suite_id = $2 and e.owner_id = $1 and (e.status in ('starting','running') or s.status = 'running')`, [owner, id]);
    for (const previous of active.rows) {
      if (previous.session_status === "running" || (!previous.session_status && Date.now() - previous.created_at.getTime() <= 5 * 60_000)) throw new SuiteError("This suite already has an active execution. Wait for it to finish before starting another.", 409);
      const status = previous.session_status ?? "error";
      const patch = { status, ...(previous.session_id ? { sessionId: previous.session_id } : { error: "Execution startup was interrupted before a run could be linked." }) };
      await client.query(`update qa_regression_suite_runs set status = $4, payload = payload || $5::jsonb where id = $1 and suite_id = $2 and owner_id = $3`, [previous.id, id, owner, status, JSON.stringify(patch)]);
    }
    const inserted = await client.query(`insert into qa_regression_suite_runs (id,suite_id,owner_id,request_key,trigger,status,payload) values ($1,$2,$3,$4,$5,$6,$7::jsonb) on conflict (suite_id,request_key) do nothing returning id`, [execution.id, id, owner, input.requestKey, execution.trigger, execution.status, JSON.stringify(execution)]);
    if (inserted.rowCount) return null;
    const previous = await client.query<{ payload: SuiteExecution }>("select payload from qa_regression_suite_runs where suite_id = $1 and owner_id = $2 and request_key = $3", [id, owner, input.requestKey]);
    if (!previous.rows[0]) throw new SuiteError("Execution reservation could not be read.", 409);
    return previous.rows[0].payload;
  });
  if (reserved) return reconcileExecution(owner, reserved);
  try {
    const uploads = await executionFixtures(id, execution.snapshot.fixtures);
    const session = await startOwnedRun(owner, { prompt: suitePrompt(execution), target: execution.targetUrl, credentials, fixtures: uploads, options: suite.options,
      executionPlan: { kind: "regression-suite", sourceId: suite.id, tests: cases.map(({ id, title }) => ({ id, title })) },
      suiteRun: { suiteId: suite.id, executionId: execution.id, suiteRevision: execution.suiteRevision },
    });
    execution.sessionId = session.id;
    execution.status = session.status === "complete" ? "complete" : session.status;
  } catch (error) {
    execution.status = "error";
    if (!(error instanceof SuiteError) && !(error instanceof RunRequestError)) console.error("Suite startup failed", execution.id, error instanceof Error ? error.name : "Unknown error");
    execution.error = error instanceof SuiteError || error instanceof RunRequestError ? error.message : "Execution startup failed. Check server configuration and logs before starting a new execution.";
  }
  await query(`update qa_regression_suite_runs set status = $4, payload = payload || $5::jsonb where id = $1 and suite_id = $2 and owner_id = $3`, [execution.id, id, owner, execution.status, JSON.stringify({ status: execution.status, ...(execution.sessionId && { sessionId: execution.sessionId }), ...(execution.error && { error: execution.error }) })]);
  return reconcileExecution(owner, execution);
}

export async function suiteRequest(request: Request): Promise<{ input: Record<string, unknown>; fixtures: FixtureUpload[] }> {
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") throw new SuiteError("Cross-origin requests are not allowed.", 403);
  const fixtures: FixtureUpload[] = [];
  let input: unknown;
  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    let form: FormData;
    try { form = await request.formData(); } catch { throw new SuiteError("The multipart request is invalid."); }
    const payload = form.get("payload");
    if (typeof payload !== "string") throw new SuiteError("The suite request is missing its JSON payload.");
    try { input = JSON.parse(payload); } catch { throw new SuiteError("The payload must be valid JSON."); }
    for (const file of form.getAll("fixtures")) {
      if (!(file instanceof File)) throw new SuiteError("Fixtures must be uploaded files.");
      if (fixtures.length >= 5 || file.size > MAX_BYTES) throw new SuiteError("Attach at most 5 fixtures, each no larger than 10 MiB.");
      fixtureName(file.name);
      fixtures.push({ name: file.name, data: Buffer.from(await file.arrayBuffer()) });
    }
  } else {
    try { input = await request.json(); } catch { throw new SuiteError("Request body must be valid JSON."); }
  }
  return { input: record(input), fixtures };
}
export function suiteFailure(error: unknown): Response {
  if (error instanceof SuiteError || error instanceof RunRequestError) return Response.json({ error: error.message }, { status: error.status });
  console.error("Regression suite request failed", error instanceof Error ? error.name : "Unknown error");
  return Response.json({ error: "Regression suites are unavailable. Check server configuration, database migration, and logs." }, { status: 500 });
}
