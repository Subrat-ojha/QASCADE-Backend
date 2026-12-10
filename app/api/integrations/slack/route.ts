import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { IntegrationError } from "@/lib/integrations";
import { disconnectSlack, getSlackConnection, updateSlackSettings } from "@/lib/slack";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json(await getSlackConnection(user.id), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not load the Slack connection." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}

export async function PUT(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  let input: unknown;
  try { input = await request.json(); }
  catch { return Response.json({ error: "Submit a JSON channel and event selection." }, { status: 400 }); }
  try { return Response.json(await updateSlackSettings(user.id, input)); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not save Slack notification settings." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}

export async function DELETE() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json(await disconnectSlack(user.id)); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not remove the local Slack connection. Try disconnecting again." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}
