import { requireUser, unauthorized } from "@/lib/auth/guard";
import { IntegrationError } from "@/lib/integrations";
import { jiraConnection } from "@/lib/jira-connection";
import { isSameOriginRequest } from "@/lib/request-origin";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    return Response.json({ url: await jiraConnection.beginJiraConnect(user.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not start Jira sign-in." }, { status: error instanceof IntegrationError ? error.status : 500 });
  }
}
