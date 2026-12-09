import { requireUser, unauthorized } from "@/lib/auth/guard";
import { scenarioFailure, scenarioRequest, validateScenarioCandidates } from "@/lib/scenario-service";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json(await validateScenarioCandidates(user.id, (await params).id, await scenarioRequest(request))); }
  catch (error) { return scenarioFailure(error); }
}
