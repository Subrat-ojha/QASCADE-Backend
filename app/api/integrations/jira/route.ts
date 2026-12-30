import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { IntegrationError } from "@/lib/integrations";
import { jiraConnection } from "@/lib/jira-connection";
import { isSameOriginRequest } from "@/lib/request-origin";

function failure(error: unknown) {
  return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not update your Jira connection." }, { status: error instanceof IntegrationError ? error.status : 500 });
}

async function input(request: Request): Promise<Record<string, unknown>> {
  const value: unknown = await request.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new IntegrationError("Enter Jira connection details as a JSON object.");
  return value as Record<string, unknown>;
}

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json(await jiraConnection.getJiraConnection(user.id)); }
  catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json(await jiraConnection.validateJiraConnection(user.id, await input(request))); }
  catch (error) { return failure(error); }
}

export async function PUT(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json(await jiraConnection.saveJiraConnection(user.id, await input(request))); }
  catch (error) { return failure(error); }
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    await jiraConnection.disconnectJira(user.id);
    return Response.json(await jiraConnection.getJiraConnection(user.id));
  } catch (error) { return failure(error); }
}
