import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { configureGithubRepositories, disconnectGithub, getGithubConnection } from "@/lib/github";
import { IntegrationError } from "@/lib/integrations";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json(await getGithubConnection(user.id)); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not load the GitHub connection." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}

export async function PUT(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  let body: unknown;
  try { body = await request.json(); }
  catch { return Response.json({ error: "Enter a valid repository selection." }, { status: 400 }); }
  try {
    const repositories = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).repositories : undefined;
    return Response.json(await configureGithubRepositories(user.id, repositories));
  } catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not save the GitHub repositories." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}

export async function DELETE() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ connected: false, ...await disconnectGithub(user.id) }); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not disconnect GitHub." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}
