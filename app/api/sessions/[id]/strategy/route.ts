import { requireUser, unauthorized } from "@/lib/auth/guard";
import { isSameOriginRequest } from "@/lib/request-origin";
import { getOwnedSession } from "@/lib/store";
import { approveStrategy } from "@/lib/strategy-review";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  if (!isSameOriginRequest(request)) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const run = await getOwnedSession((await params).id, user.id);
  if (!run) return Response.json({ error: "Run not found." }, { status: 404 });
  const body = await request.json().catch(() => null);
  try {
    if (!await approveStrategy(run, user.id, body?.answers)) return Response.json({ error: "This plan is no longer awaiting approval." }, { status: 409 });
    return Response.json({ approved: true });
  } catch (error) {
    if (error instanceof RangeError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
