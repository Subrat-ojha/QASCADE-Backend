import { requireUser, unauthorized } from "@/lib/auth/guard";
import { issueClip } from "@/lib/replay-clip";
import { getOwnedSession, sessionDir } from "@/lib/store";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; bugId: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id, bugId } = await params;
  if (!/^\d+$/.test(bugId) || !Number.isSafeInteger(Number(bugId))) return Response.json({ error: "Finding not found." }, { status: 404 });
  const session = await getOwnedSession(id, user.id);
  const bug = session?.bugs.find((item) => item.id === Number(bugId));
  if (!session || !bug) return Response.json({ error: "Finding not found." }, { status: 404 });
  const sourceId = bug.sourceSessionId ?? session.id;
  const source = sourceId === session.id ? session : await getOwnedSession(sourceId, user.id);
  if (!source) return Response.json({ error: "Source recording not found." }, { status: 404 });
  if (source.status === "running") return Response.json({ error: "The reproduction recording is still being finalized." }, { status: 409 });
  try {
    const file = await issueClip(sessionDir(sourceId), bug, source);
    if (!file) return Response.json({ error: "No focused reproduction was recorded for this finding. Full-session footage is not used as bug evidence." }, { status: 422 });
    return Response.json({ url: `/api/sessions/${sourceId}/files/${file}` });
  } catch (error) {
    console.error("Could not prepare issue reproduction clip:", error);
    return Response.json({ error: "Could not prepare the focused clip. Check that FFmpeg is installed and the source recordings are available." }, { status: 500 });
  }
}
