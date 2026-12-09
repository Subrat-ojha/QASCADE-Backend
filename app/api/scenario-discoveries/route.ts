import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { createScenarioDiscovery, listScenarioDiscoveries, scenarioFailure, scenarioRequest } from "@/lib/scenario-service";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ discoveries: await listScenarioDiscoveries(user.id) }); }
  catch (error) { return scenarioFailure(error); }
}
export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ discovery: await createScenarioDiscovery(user.id, await scenarioRequest(request)) }, { status: 201 }); }
  catch (error) { return scenarioFailure(error); }
}
