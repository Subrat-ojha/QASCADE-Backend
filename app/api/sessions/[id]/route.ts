import { requireUser, unauthorized } from "@/lib/auth/guard";
import { estimateCost } from "@/lib/pricing";
import { getOwnedSession, getRunUsage } from "@/lib/store";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const session = await getOwnedSession((await params).id, user.id);
  if (!session) return Response.json({ error: "Session not found." }, { status: 404 });
  if (session.parentId) return Response.json(session);
  // A run's cost covers its own planning calls plus every worker's calls, which live on child sessions.
  const runUsage = await getRunUsage(session.id, user.id);
  return Response.json({ ...session, runUsage, cost: estimateCost(runUsage) });
}
