import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { knowledgeFailure, knowledgeRequest, listKnowledge, saveKnowledge } from "@/lib/knowledge-service";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ knowledge: await listKnowledge(user.id) }); }
  catch (error) { return knowledgeFailure(error); }
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ knowledge: await saveKnowledge(user.id, null, await knowledgeRequest(request)) }, { status: 201 }); }
  catch (error) { return knowledgeFailure(error); }
}
