import { requireUser, unauthorized } from "@/lib/auth/guard";
import { getOwnedSession } from "@/lib/store";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const session = await getOwnedSession((await params).id, user.id);
  if (!session) return Response.json({ error: "Session not found." }, { status: 404 });
  return Response.json(session);
}
