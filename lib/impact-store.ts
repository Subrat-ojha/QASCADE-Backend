import { randomUUID } from "node:crypto";
import { getPool, query } from "./db";
import type { ConnectedImpact, ImpactSummary } from "./impact-types";
import { RunRequestError } from "./run-start";
import { targetUrls } from "./targets";
import { getOwnedSession } from "./store";
import type { Session } from "./types";

export async function createImpact(ownerId: string, repository: string, pullNumber: number): Promise<ConnectedImpact> {
  const impact: ConnectedImpact = {
    id: randomUUID().replaceAll("-", ""), repository, pullNumber, title: `Pull request #${pullNumber}`,
    url: `https://github.com/${repository}/pull/${pullNumber}`, baseSha: "", headSha: "", createdAt: Date.now(), status: "analyzing",
    summary: "", tests: [], graph: { changedFiles: [], affectedFiles: [], warnings: [] }, warnings: [], usage: { input: 0, output: 0, calls: 0 },
  };
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(hashtext($1))", [`impact:${ownerId}`]);
    await client.query(`update qa_change_impacts set status = 'error', payload = payload || '{"status":"error","error":"Analysis was interrupted. Analyze the pull request again."}'::jsonb where owner_id = $1 and status = 'analyzing' and created_at < now() - interval '5 minutes'`, [ownerId]);
    const limits = await client.query<{ active: number; today: number }>(`select count(*) filter (where status = 'analyzing')::int as active, count(*)::int as today from qa_change_impacts where owner_id = $1 and created_at > now() - interval '1 day'`, [ownerId]);
    if (limits.rows[0].active) throw new RunRequestError("An impact analysis is already running. Wait for it to finish.", 409);
    if (limits.rows[0].today >= 30) throw new RunRequestError("Daily change-impact limit reached (30 analyses).", 429);
    await client.query(`insert into qa_change_impacts (id, owner_id, repository, pull_number, status, payload) values ($1,$2,$3,$4,$5,$6::jsonb)`, [impact.id, ownerId, repository, pullNumber, impact.status, JSON.stringify(impact)]);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally { client.release(); }
  return impact;
}

export async function saveImpact(ownerId: string, impact: ConnectedImpact) {
  const result = await query(`update qa_change_impacts set status = $3, payload = $4::jsonb where id = $1 and owner_id = $2`, [impact.id, ownerId, impact.status, JSON.stringify(impact)]);
  if (!result.rowCount) throw new RunRequestError("Impact analysis not found.", 404);
}

export async function getImpact(ownerId: string, id: string): Promise<ConnectedImpact | null> {
  const result = await query<{ payload: ConnectedImpact }>(`select payload from qa_change_impacts where id = $1 and owner_id = $2`, [id, ownerId]);
  return result.rows[0]?.payload ?? null;
}

export async function listImpacts(ownerId: string): Promise<ImpactSummary[]> {
  const result = await query<{ summary: Omit<ImpactSummary, "origins">; urls: (string | null)[] }>(
    `select jsonb_build_object('id',id,'repository',repository,'pullNumber',pull_number,'status',status,
            'title',payload->>'title','createdAt',payload->'createdAt','headRunId',payload->>'headRunId','baseRunId',payload->>'baseRunId') as summary,
            array[payload->>'applicationOrigin',payload->>'headUrl',payload->>'baseUrl'] as urls
       from qa_change_impacts where owner_id = $1 order by created_at desc limit 20`, [ownerId]);
  return result.rows.map(({ summary, urls }) => ({
    ...summary,
    origins: [...new Set(urls.flatMap(url => url && URL.canParse(url) && /^https?:\/\//i.test(url) ? [new URL(url).origin] : []))],
  }));
}

/** A durable claim prevents duplicate launches even across web instances. */
export async function claimImpactLaunch(ownerId: string, id: string) {
  const result = await query(`update qa_change_impacts set launch_claimed = true where id = $1 and owner_id = $2 and status = 'ready' and launch_claimed = false`, [id, ownerId]);
  if (!result.rowCount) throw new RunRequestError("This plan is not ready or a launch is already in progress. Refresh and check Executions before retrying.", 409);
}
export async function releaseImpactLaunch(ownerId: string, id: string) {
  await query(`update qa_change_impacts set launch_claimed = false where id = $1 and owner_id = $2`, [id, ownerId]);
}

/** Only this repository's linked runs or this application's exact origins enter model history. */
export async function impactHistory(ownerId: string, repository: string, urls: string[]): Promise<Session[]> {
  const origins = new Set(urls.map((url) => new URL(url).origin));
  const candidates = await query<{ id: string; prompt: string; linked: boolean }>(`select s.id, s.prompt, exists(select 1 from qa_change_impacts i where i.owner_id = $1 and i.repository = $2 and (i.payload->>'headRunId' = s.id or i.payload->>'baseRunId' = s.id)) as linked from qa_sessions s where s.owner_id = $1 and s.parent_id is null and s.status in ('complete','stopped','error') order by s.created_at desc limit 50`, [ownerId, repository]);
  const ids = candidates.rows.filter((row) => row.linked || targetUrls(row.prompt).slice(0, 1).some((url) => origins.has(new URL(url).origin))).slice(0, 3).map((row) => row.id);
  const sessions = await Promise.all(ids.map((id) => getOwnedSession(id, ownerId)));
  return sessions.filter((session): session is Session => session !== null);
}
