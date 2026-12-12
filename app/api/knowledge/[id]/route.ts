import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { deleteKnowledge, getKnowledge, knowledgeFailure, knowledgeRequest, saveKnowledge } from "@/lib/knowledge-service";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ knowledge: await getKnowledge(user.id, (await params).id) }); }
  catch (error) { return knowledgeFailure(error); }
}

export async function PUT(request: Request, { params }: Context) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ knowledge: await saveKnowledge(user.id, (await params).id, await knowledgeRequest(request)) }); }
  catch (error) { return knowledgeFailure(error); }
}

export async function DELETE(request: Request, { params }: Context) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const body = await knowledgeRequest(request);
    await deleteKnowledge(user.id, (await params).id, body.revision);
    return Response.json({ deleted: true });
  } catch (error) { return knowledgeFailure(error); }
}
