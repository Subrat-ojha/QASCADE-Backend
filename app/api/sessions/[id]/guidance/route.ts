import { requireUser, unauthorized } from "@/lib/auth/guard";
import { addGuidance, MAX_GUIDANCE_CHARS, MAX_GUIDANCE_PER_RUN } from "@/lib/guidance";
import { getOwnedSession } from "@/lib/store";

function fail(error: string, status = 400) {
  return Response.json({ error }, { status });
}

/** The run owner sends an instruction to every worker, or to one worker, of a running run. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const session = await getOwnedSession((await params).id, user.id);
  if (!session) return fail("Session not found.", 404);
  if (session.parentId) return fail("Send messages to the run, not to one of its worker sessions.");
  if (session.status !== "running") return fail("This run has ended. Start a follow-up run instead.", 409);

  let body: unknown;
  try { body = await request.json(); }
  catch { return fail("Request body must be a JSON object."); }
  if (body === null || typeof body !== "object" || Array.isArray(body)) return fail("Request body must be a JSON object.");
  const { text, workerId } = body as Record<string, unknown>;
  if (typeof text !== "string" || !text.trim()) return fail("Enter a message for the agents.");
  if (text.length > MAX_GUIDANCE_CHARS) return fail(`Messages can be at most ${MAX_GUIDANCE_CHARS} characters.`);
  if (workerId !== undefined && workerId !== null) {
    const worker = typeof workerId === "string" ? session.workers?.find((item) => item.id === workerId) : undefined;
    if (!worker) return fail("That worker is not part of this run.");
    if (worker.status !== "running" && worker.status !== "queued") return fail(`${worker.name} has already finished. Send the message to all workers or start a follow-up run.`, 409);
  }

  const id = await addGuidance(session.id, user.id, text.trim(), typeof workerId === "string" ? workerId : null);
  if (id === null) return fail(`A run accepts at most ${MAX_GUIDANCE_PER_RUN} messages.`, 429);
  return Response.json({ id });
}
