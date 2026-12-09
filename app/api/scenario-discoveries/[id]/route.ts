import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { getScenarioDiscovery, scenarioFailure } from "@/lib/scenario-service";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const discovery = await getScenarioDiscovery(user.id, (await params).id);
    return discovery ? Response.json({ discovery }) : Response.json({ error: "Scenario discovery not found." }, { status: 404 });
  } catch (error) { return scenarioFailure(error); }
}
