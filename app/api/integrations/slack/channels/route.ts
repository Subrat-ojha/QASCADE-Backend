import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { IntegrationError } from "@/lib/integrations";
import { listSlackChannels } from "@/lib/slack";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    return Response.json(await listSlackChannels(user.id, new URL(request.url).searchParams.get("cursor") ?? ""), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not load Slack channels." }, { status: error instanceof IntegrationError ? error.status : 500 });
  }
}
