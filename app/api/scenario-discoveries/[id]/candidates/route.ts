import { requireUser, unauthorized } from "@/lib/auth/guard";
import { scenarioFailure, scenarioRequest, updateScenarioCandidates } from "@/lib/scenario-service";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ discovery: await updateScenarioCandidates(user.id, (await params).id, await scenarioRequest(request)) }); }
  catch (error) { return scenarioFailure(error); }
}
