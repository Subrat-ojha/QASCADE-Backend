import { requireUser, unauthorized } from "@/lib/auth/guard";
import { scenarioFailure, scenarioRequest, stopScenarioDiscovery } from "@/lib/scenario-service";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    await scenarioRequest(request, false);
    return Response.json({ discovery: await stopScenarioDiscovery(user.id, (await params).id) });
  } catch (error) { return scenarioFailure(error); }
}
