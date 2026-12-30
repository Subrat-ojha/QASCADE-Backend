import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { deleteRunCredentials } from "./credentials";
import { query } from "./db";
import { estimateCost, llmPricing } from "./pricing";
import { notifySlackRun } from "./slack";
import type { CaseCounts, FindingSummary, Session, SessionStatus, SessionSummary, TokenUsage } from "./types";

const DATA_ROOT = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data");
const SESSIONS_DIR = path.join(DATA_ROOT, "sessions");
const FRAMES_DIR = path.join(DATA_ROOT, "frames");
const INLINE = process.env.RUNNER_MODE === "inline";
const FALLBACK_OWNER = process.env.LOCAL_OWNER_ID || "local";

type Running = { session: Session; abort: AbortController; frame?: Buffer };
type SessionRow = { payload: Session; status: SessionStatus; owner_id: string };
type SessionListRow = {
  suite_run: Session["suiteRun"] | null;
  discovery_id: string | null;
  id: string;
  prompt: string;
  status: SessionStatus;
  created_at: Date;
  bugs_count: number;
  worker_count: number;
  active_workers: number;
  last_event_at: Date | null;
  case_counts: CaseCounts | null;
  tokens_in: string | number;
  tokens_out: string | number;
  llm_calls: string | number;
};
type FindingRow = { id: string; prompt: string; status: SessionStatus; created_at: Date; payload: Session };

export type JobRecord = {
  id: string;
  session_id: string;
  owner_id: string;
  status: string;
  attempts: number;
  cancel_requested: boolean;
};

// Kept on globalThis so route handlers and dev-mode reloads share the same map.
const g = globalThis as typeof globalThis & {
  __qaRunning?: Map<string, Running>;
  __qaSaves?: Map<string, Promise<void>>;
};
const running = (g.__qaRunning ??= new Map<string, Running>());
const saves = (g.__qaSaves ??= new Map<string, Promise<void>>());

export const sessionDir = (id: string) => path.join(SESSIONS_DIR, id);
export const framesDir = () => FRAMES_DIR;

function testCounts(tests: Session["testCases"]): CaseCounts | null {
  if (!tests) return null;
  const counts: CaseCounts = { total: 0, pending: 0, running: 0, passed: 0, failed: 0, blocked: 0, not_applicable: 0 };
  for (const test of tests) {
    counts.total++;
    counts[test.status]++;
  }
  return counts;
}

function sessionCaseCounts(session: Session): CaseCounts | null {
  if (session.workers !== undefined) {
    if (!session.workers.length) return null;
    return testCounts(session.workers.flatMap((worker) => worker.testCases));
  }
  if (session.testCases !== undefined) return testCounts(session.testCases);
  return null;
}

function blockTests(tests: Session["testCases"], reason: string) {
  for (const test of tests ?? []) {
    if (test.status !== "pending" && test.status !== "running") continue;
    test.status = "blocked";
    test.completedAt = Date.now();
    test.notes = test.notes ? `${test.notes}\n${reason}` : reason;
  }
}

function blockUnfinished(session: Session, reason: string) {
  if (session.workers) {
    for (const worker of session.workers) blockTests(worker.testCases, reason);
  } else {
    blockTests(session.testCases, reason);
  }
}

async function hydrate(row: SessionRow): Promise<Session> {
  const session = row.payload;
  session.status = row.status;
  session.ownerId = row.owner_id;
  if (INLINE && session.status === "running" && !running.has(session.id)) {
    const reason = "Server restarted before this assertion could be verified.";
    session.status = "stopped";
    session.summary = session.summary ? `${session.summary}\nStopped after server restart.` : "Stopped after server restart.";
    blockUnfinished(session, reason);
    for (const worker of session.workers ?? []) {
      if (worker.status !== "running" && worker.status !== "queued") continue;
      worker.status = "stopped";
      worker.summary = worker.summary ? `${worker.summary}\nStopped after server restart.` : "Stopped after server restart.";
      blockTests(worker.testCases, reason);
    }
    await saveSession(session).catch(() => {});
  }
  return session;
}

export async function saveSession(session: Session) {
  const ownerId = session.ownerId ?? FALLBACK_OWNER;
  session.ownerId = ownerId;
  const payload = JSON.stringify(session);
  const shouldNotify = !session.parentId && !!session.slackConnectionId && (session.status === "complete" || session.status === "error");
  const workers = session.workers ?? [];
  const caseCounts = sessionCaseCounts(session);
  const workerCount = session.workers?.length ?? 1;
  const activeWorkers = session.workers !== undefined
    ? workers.filter((worker) => worker.status === "running").length
    : session.status === "running" ? 1 : 0;
  let lastEventAt = session.createdAt;
  for (const event of session.events) lastEventAt = Math.max(lastEventAt, event.at);

  const previous = saves.get(session.id) ?? Promise.resolve();
  const pending = previous.catch(() => {}).then(async () => {
    await query(
      `insert into qa_sessions
        (id, owner_id, parent_id, worker_name, prompt, status, created_at, updated_at,
         bugs_count, worker_count, active_workers, case_counts, last_event_at, payload,
         tokens_in, tokens_out, llm_calls)
       values ($1,$2,$3,$4,$5,$6,$7,now(),$8,$9,$10,$11::jsonb,$12,$13::jsonb,$14,$15,$16)
       on conflict (id) do update set
         parent_id = excluded.parent_id,
         worker_name = excluded.worker_name,
         prompt = excluded.prompt,
         status = excluded.status,
         updated_at = now(),
         bugs_count = excluded.bugs_count,
         worker_count = excluded.worker_count,
         active_workers = excluded.active_workers,
         case_counts = excluded.case_counts,
         last_event_at = excluded.last_event_at,
         payload = excluded.payload,
         tokens_in = excluded.tokens_in,
         tokens_out = excluded.tokens_out,
         llm_calls = excluded.llm_calls`,
      [
        session.id,
        ownerId,
        session.parentId ?? null,
        session.workerName ?? null,
        session.prompt,
        session.status,
        new Date(session.createdAt),
        session.bugs.length,
        workerCount,
        activeWorkers,
        caseCounts ? JSON.stringify(caseCounts) : null,
        new Date(lastEventAt),
        payload,
        session.usage?.input ?? 0,
        session.usage?.output ?? 0,
        session.usage?.calls ?? 0,
      ],
    );
    if (shouldNotify) {
      await notifySlackRun(session).catch(() => console.error("Could not deliver the run notification."));
    }
  });
  saves.set(session.id, pending);
  try { await pending; }
  finally { if (saves.get(session.id) === pending) saves.delete(session.id); }
}

export async function getSession(id: string): Promise<Session | null> {
  if (!/^[a-z0-9]+$/.test(id)) return null;
  const live = running.get(id);
  if (live) return live.session;
  const result = await query<SessionRow>(`select payload, status, owner_id from qa_sessions where id = $1`, [id]);
  return result.rows[0] ? hydrate(result.rows[0]) : null;
}

export async function getOwnedSession(id: string, ownerId: string): Promise<Session | null> {
  if (!/^[a-z0-9]+$/.test(id)) return null;
  const result = await query<SessionRow>(`select payload, status, owner_id from qa_sessions where id = $1 and owner_id = $2`, [id, ownerId]);
  return result.rows[0] ? hydrate(result.rows[0]) : null;
}

/** Read actual child sessions alongside usage, including runs with no token reports. */
export async function getRunDetails(id: string, ownerId: string): Promise<{ runUsage?: TokenUsage; childIds: string[] }> {
  if (!/^[a-z0-9]+$/.test(id)) return { childIds: [] };
  const result = await query<{ tokens_in: string | number; tokens_out: string | number; llm_calls: string | number; child_ids: string[] }>(
    `select s.tokens_in + coalesce(sum(c.tokens_in), 0) as tokens_in,
            s.tokens_out + coalesce(sum(c.tokens_out), 0) as tokens_out,
            s.llm_calls + coalesce(sum(c.llm_calls), 0) as llm_calls,
            array_remove(array_agg(c.id), null) as child_ids
       from qa_sessions s
       left join qa_sessions c on c.parent_id = s.id and c.owner_id = s.owner_id
      where s.id = $1 and s.owner_id = $2
      group by s.id`,
    [id, ownerId],
  );
  const row = result.rows[0];
  const calls = Number(row?.llm_calls) || 0;
  const runUsage = row && calls ? { input: Number(row.tokens_in) || 0, output: Number(row.tokens_out) || 0, calls } : undefined;
  return { runUsage, childIds: row?.child_ids ?? [] };
}

export async function listSessions(ownerId: string): Promise<SessionSummary[]> {
  const result = await query<SessionListRow>(
    `select s.id, s.prompt, s.status, s.created_at, s.bugs_count, s.worker_count, s.active_workers, s.last_event_at, s.case_counts,
            regression.suite_run, discovery.id as discovery_id,
            s.tokens_in + coalesce(c.tokens_in, 0) as tokens_in,
            s.tokens_out + coalesce(c.tokens_out, 0) as tokens_out,
            s.llm_calls + coalesce(c.llm_calls, 0) as llm_calls
       from qa_sessions s
       left join qa_scenario_discoveries discovery on discovery.session_id = s.id and discovery.owner_id = s.owner_id
       left join (
         select id, payload->'suiteRun' as suite_run from qa_sessions
          where owner_id = $1 and parent_id is null and payload ? 'suiteRun'
       ) regression on regression.id = s.id
       left join lateral (
         select sum(tokens_in) as tokens_in, sum(tokens_out) as tokens_out, sum(llm_calls) as llm_calls
           from qa_sessions
          where parent_id = s.id
       ) c on true
      where s.owner_id = $1 and s.parent_id is null
      order by s.created_at desc`,
    [ownerId],
  );
  const pricing = llmPricing();
  return result.rows.map((row) => {
    const calls = Number(row.llm_calls) || 0;
    const usage = calls ? { input: Number(row.tokens_in) || 0, output: Number(row.tokens_out) || 0, calls } : undefined;
    return {
      id: row.id,
      prompt: row.prompt,
      status: row.status,
      createdAt: row.created_at.getTime(),
      bugs: row.bugs_count,
      suiteRun: row.suite_run ?? undefined,
      scenarioDiscoveryId: row.discovery_id ?? undefined,
      workerCount: row.worker_count,
      activeWorkers: row.active_workers,
      lastEventAt: (row.last_event_at ?? row.created_at).getTime(),
      caseCounts: row.case_counts ?? undefined,
      usage,
      cost: estimateCost(usage, pricing),
    };
  });
}

export async function listFindings(ownerId: string): Promise<FindingSummary[]> {
  const result = await query<FindingRow>(
    `select id, prompt, status, created_at, payload
       from qa_sessions
      where owner_id = $1 and parent_id is null and bugs_count > 0
      order by created_at desc`,
    [ownerId],
  );
  const findings: FindingSummary[] = [];
  for (const row of result.rows) {
    const session = row.payload;
    if (!Array.isArray(session.bugs)) continue;
    const reportedAt = new Map<number, number>();
    for (const event of session.events ?? []) {
      if (event.type === "bug" && !reportedAt.has(event.bugId)) reportedAt.set(event.bugId, event.at);
    }
    for (const bug of session.bugs) {
      findings.push({
        ...bug,
        runId: row.id,
        runPrompt: row.prompt,
        runCreatedAt: row.created_at.getTime(),
        runStatus: row.status,
        reportedAt: reportedAt.get(bug.id),
      });
    }
  }
  return findings.sort((a, b) => b.runCreatedAt - a.runCreatedAt || a.id - b.id);
}

export function registerRun(session: Session) {
  const abort = new AbortController();
  running.set(session.id, { session, abort });
  return abort;
}

export function endRun(id: string) {
  running.delete(id);
}

const frameCache = new Map<string, Buffer>();
const frameDirty = new Set<string>();
let frameTimer: NodeJS.Timeout | undefined;

/** Latest live frame (JPEG) of a running session, shared through the data volume. */
export function setFrame(id: string, jpeg: Buffer) {
  if (!/^[a-z0-9]+$/.test(id)) return;
  const live = running.get(id);
  if (live) live.frame = jpeg;
  frameCache.set(id, jpeg);
  frameDirty.add(id);
  if (frameTimer) return;
  frameTimer = setTimeout(() => {
    frameTimer = undefined;
    void flushFrames();
  }, 250);
}

async function flushFrames() {
  const ids = [...frameDirty];
  frameDirty.clear();
  if (!ids.length) return;
  try {
    await mkdir(FRAMES_DIR, { recursive: true });
    await Promise.all(ids.map(async (id) => {
      const frame = frameCache.get(id);
      if (frame) await writeFile(path.join(FRAMES_DIR, `${id}.jpg`), frame);
    }));
  } catch (error) {
    console.error("Could not write a live browser frame", error);
  }
}

export async function getFrame(id: string): Promise<Buffer | undefined> {
  if (!/^[a-z0-9]+$/.test(id)) return undefined;
  const live = running.get(id);
  if (live?.frame) return live.frame;
  try {
    return await readFile(path.join(FRAMES_DIR, `${id}.jpg`));
  } catch {
    return undefined;
  }
}

export async function stopSession(id: string, ownerId?: string): Promise<boolean> {
  if (!/^[a-z0-9]+$/.test(id)) return false;
  const owned = await query<{ status: SessionStatus }>(
    `select status from qa_sessions where id = $1 and ($2::text is null or owner_id = $2)`,
    [id, ownerId ?? null],
  );
  if (!owned.rows[0]) return false;

  running.get(id)?.abort.abort();
  const active = await query<{ active: number }>(
    `select count(*) filter (where status = 'running')::int as active from qa_jobs where session_id = $1`,
    [id],
  );
  await query(
    `update qa_jobs
        set cancel_requested = true,
            status = case when status = 'queued' then 'cancelled' else status end,
            updated_at = now()
      where session_id = $1 and status in ('queued', 'running')`,
    [id],
  );
  await query(`update qa_sessions set cancel_requested = true, updated_at = now() where id = $1`, [id]);

  if (!active.rows[0]?.active) {
    const session = await getSession(id);
    if (session && session.status === "running") {
      const reason = "Stopped before this assertion could be verified.";
      session.status = "stopped";
      session.summary ??= "Stopped before a worker started.";
      blockUnfinished(session, reason);
      for (const worker of session.workers ?? []) {
        if (worker.status !== "running" && worker.status !== "queued") continue;
        worker.status = "stopped";
        worker.summary ??= "Stopped before this worker completed.";
      }
      await saveSession(session);
    }
    // No worker will reach orchestration's cleanup, so discard the test account here.
    await deleteRunCredentials(id).catch(() => {});
  }
  return true;
}

export async function markSessionError(id: string, message: string) {
  const session = await getSession(id);
  if (!session || session.status !== "running") return;
  session.status = "error";
  session.summary = session.summary ? `${session.summary}\n${message}` : message;
  for (const worker of session.workers ?? []) {
    if (worker.status !== "running" && worker.status !== "queued") continue;
    worker.status = "error";
    worker.summary ??= message;
  }
  blockUnfinished(session, message);
  await saveSession(session);
  await deleteRunCredentials(id).catch(() => {});
}

export async function enqueueRun(sessionId: string, ownerId: string) {
  await query(
    `insert into qa_jobs (session_id, owner_id)
     select $1, $2
      where not exists (
        select 1 from qa_jobs where session_id = $1 and status in ('queued', 'running')
      )`,
    [sessionId, ownerId],
  );
}

export async function claimJob(workerId: string): Promise<JobRecord | null> {
  await reapStaleJobs();
  const result = await query<JobRecord>(
    `with next as (
       select id from qa_jobs
        where status = 'queued' and available_at <= now()
        order by created_at
        for update skip locked
        limit 1
     )
     update qa_jobs job
        set status = 'running',
            attempts = attempts + 1,
            locked_by = $1,
            locked_at = now(),
            heartbeat_at = now(),
            updated_at = now()
       from next
      where job.id = next.id
      returning job.id, job.session_id, job.owner_id, job.status, job.attempts, job.cancel_requested`,
    [workerId],
  );
  return result.rows[0] ?? null;
}

export async function heartbeatJob(id: string) {
  await query(`update qa_jobs set heartbeat_at = now(), updated_at = now() where id = $1 and status = 'running'`, [id]);
}

export async function completeJob(id: string, status: "complete" | "error" | "cancelled", error?: string) {
  await query(
    `update qa_jobs
        set status = $2,
            error = $3,
            locked_by = null,
            locked_at = null,
            updated_at = now()
      where id = $1`,
    [id, status, error ?? null],
  );
}

export async function jobCancelRequested(id: string): Promise<boolean> {
  const result = await query<{ cancel_requested: boolean }>(`select cancel_requested from qa_jobs where id = $1`, [id]);
  return result.rows[0]?.cancel_requested === true;
}

let lastCredentialPurge = 0;

async function reapStaleJobs() {
  const stale = await query<{ session_id: string }>(
    `update qa_jobs
        set status = 'error',
            error = coalesce(error, 'Worker heartbeat expired'),
            locked_by = null,
            locked_at = null,
            updated_at = now()
      where status = 'running' and heartbeat_at < now() - interval '2 minutes'
      returning session_id`,
  );
  for (const row of stale.rows) {
    await markSessionError(row.session_id, "The worker stopped responding before this run could finish.").catch((error) => {
      console.error("Could not mark a stale session as failed", error);
    });
  }
  // Safety net, at most once a minute: test-account credentials never outlive their run, even if cleanup was missed.
  if (Date.now() - lastCredentialPurge < 60_000) return;
  lastCredentialPurge = Date.now();
  await query(
    `delete from qa_run_credentials c
      where c.created_at < now() - interval '1 day'
         or not exists (select 1 from qa_sessions s where s.id = c.session_id and s.status = 'running')`,
  ).catch((error) => console.error("Could not purge expired test-account credentials", error));
}

export async function getUserUsage(ownerId: string): Promise<{ runsToday: number; activeRuns: number }> {
  const result = await query<{ runs_today: number; active_runs: number }>(
    `select
        count(*) filter (where created_at > now() - interval '1 day')::int as runs_today,
        count(*) filter (where status = 'running')::int as active_runs
       from qa_sessions
      where owner_id = $1 and parent_id is null`,
    [ownerId],
  );
  return {
    runsToday: result.rows[0]?.runs_today ?? 0,
    activeRuns: result.rows[0]?.active_runs ?? 0,
  };
}
