import { requireUser, unauthorized } from "@/lib/auth/guard";
import { stopSession } from "@/lib/store";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const stopped = await stopSession((await params).id, user.id);
  if (!stopped) return Response.json({ error: "Session not found." }, { status: 404 });
  return Response.json({ stopped: true });
}
