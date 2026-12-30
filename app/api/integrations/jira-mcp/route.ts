import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { IntegrationError } from "@/lib/integrations";
import { jiraMcp } from "@/lib/jira-mcp";
import { isSameOriginRequest } from "@/lib/request-origin";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json(await jiraMcp.status(user.id), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not load the Rovo MCP connection." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}

export async function DELETE(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  if (!isSameOriginRequest(request)) return Response.json({ error: "Forbidden." }, { status: 403 });
  try { return Response.json(await jiraMcp.disconnect(user.id)); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not disconnect Rovo MCP." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}
