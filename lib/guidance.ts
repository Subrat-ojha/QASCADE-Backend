import { query } from "./db";

export const MAX_GUIDANCE_CHARS = 2000;
export const MAX_GUIDANCE_PER_RUN = 50;

export type Guidance = { id: number; text: string; workerId: string | null; createdAt: number };

type Row = { id: string; text: string; worker_id: string | null; created_at: Date };

export async function addGuidance(sessionId: string, ownerId: string, text: string, workerId: string | null) {
  const result = await query<{ id: string }>(
    `insert into qa_guidance (session_id, owner_id, worker_id, text)
     select $1, $2, $3, $4
      where (select count(*) from qa_guidance where session_id = $1) < $5
     returning id`,
    [sessionId, ownerId, workerId, text, MAX_GUIDANCE_PER_RUN],
  );
  return result.rows[0] ? Number(result.rows[0].id) : null;
}

/** Messages for one worker (targeted at it or at every worker) newer than `afterId`. */
export async function guidanceSince(sessionId: string, workerId: string, afterId: number): Promise<Guidance[]> {
  const result = await query<Row>(
    `select id, text, worker_id, created_at from qa_guidance
      where session_id = $1 and id > $2 and (worker_id is null or worker_id = $3)
      order by id`,
    [sessionId, afterId, workerId],
  );
  return result.rows.map((row) => ({ id: Number(row.id), text: row.text, workerId: row.worker_id, createdAt: row.created_at.getTime() }));
}
