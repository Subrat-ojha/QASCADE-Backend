import { requireUser, unauthorized } from "@/lib/auth/guard";
import { getFrame, getOwnedSession } from "@/lib/store";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const id = (await params).id;
  if (!(await getOwnedSession(id, user.id))) return new Response(null, { status: 404 });
  const frame = await getFrame(id);
  if (!frame) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(frame), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
  });
}
