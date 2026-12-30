import { requireUser, unauthorized } from "@/lib/auth/guard";
import { IntegrationError } from "@/lib/integrations";
import { jiraMcp } from "@/lib/jira-mcp";
import { isSameOriginRequest } from "@/lib/request-origin";

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  if (!isSameOriginRequest(request)) return Response.json({ error: "Forbidden." }, { status: 403 });
  try { return Response.json({ url: await jiraMcp.begin(user.id) }, { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not start the Rovo MCP connection." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}
