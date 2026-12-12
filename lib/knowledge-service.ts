import { randomUUID } from "node:crypto";
import { query } from "./db";
import { KnowledgeError, normalizeKnowledge, runKnowledgeSnapshot, summarizeKnowledge, type KnowledgeBase, type KnowledgeSummary, type RunKnowledge } from "./knowledge-model";
import { isSameOriginRequest } from "./request-origin";
export { KnowledgeError } from "./knowledge-model";

const ID = /^[a-f0-9]{32}$/;

async function owned(owner: string, id: string): Promise<KnowledgeBase | null> {
  if (!ID.test(id)) return null;
  const result = await query<{ payload: KnowledgeBase }>("select payload from qa_knowledge_bases where id = $1 and owner_id = $2", [id, owner]);
  return result.rows[0]?.payload ?? null;
}

export async function listKnowledge(owner: string): Promise<KnowledgeSummary[]> {
  const result = await query<{ payload: KnowledgeBase }>("select payload from qa_knowledge_bases where owner_id = $1 order by updated_at desc", [owner]);
  return result.rows.map((row) => summarizeKnowledge(row.payload));
}

export async function getKnowledge(owner: string, id: string): Promise<KnowledgeBase> {
  const knowledge = await owned(owner, id);
  if (!knowledge) throw new KnowledgeError("Knowledge base not found.", 404);
  return knowledge;
}

/** Creates (id null) or updates with a revision check, so concurrent editors never overwrite each other silently. */
export async function saveKnowledge(owner: string, id: string | null, input: unknown): Promise<KnowledgeBase> {
  const previous = id ? await getKnowledge(owner, id) : null;
  const knowledge = normalizeKnowledge(input, previous, previous?.id ?? randomUUID().replaceAll("-", ""));
  if (previous) {
    const changed = await query("update qa_knowledge_bases set revision = $3, payload = $4::jsonb, updated_at = now() where id = $1 and owner_id = $2 and revision = $5",
      [knowledge.id, owner, knowledge.revision, JSON.stringify(knowledge), previous.revision]);
    if (!changed.rowCount) throw new KnowledgeError("This knowledge base changed since you opened it. Reload before saving.", 409);
  } else {
    await query("insert into qa_knowledge_bases (id, owner_id, revision, payload) values ($1, $2, $3, $4::jsonb)", [knowledge.id, owner, knowledge.revision, JSON.stringify(knowledge)]);
  }
  return knowledge;
}

/** Runs keep their own frozen copy, so deleting never changes a past run's record. */
export async function deleteKnowledge(owner: string, id: string, revision: unknown): Promise<void> {
  const current = await getKnowledge(owner, id);
  if (revision !== current.revision) throw new KnowledgeError("This knowledge base changed since you opened it. Reload before deleting.", 409);
  const removed = await query("delete from qa_knowledge_bases where id = $1 and owner_id = $2 and revision = $3", [id, owner, current.revision]);
  if (!removed.rowCount) throw new KnowledgeError("This knowledge base changed since you opened it. Reload before deleting.", 409);
}

/** The frozen copy a new run receives. */
export async function knowledgeForRun(owner: string, id: string): Promise<RunKnowledge> {
  return runKnowledgeSnapshot(await getKnowledge(owner, id));
}

export async function knowledgeRequest(request: Request): Promise<Record<string, unknown>> {
  if (!isSameOriginRequest(request)) throw new KnowledgeError("Cross-origin requests are not allowed.", 403);
  let body: unknown;
  try { body = await request.json(); } catch { throw new KnowledgeError("Request body must be valid JSON."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new KnowledgeError("Request body must be a JSON object.");
  return body as Record<string, unknown>;
}

export function knowledgeFailure(error: unknown): Response {
  if (error instanceof KnowledgeError) return Response.json({ error: error.message }, { status: error.status });
  console.error("Knowledge request failed", error instanceof Error ? error.name : "Unknown error");
  return Response.json({ error: "Knowledge bases are unavailable. Check the server configuration, database migration and logs." }, { status: 500 });
}
