import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { disconnectGithub, getGithubConnection, GithubError } from "@/lib/github";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json(await getGithubConnection(user.id)); }
  catch (error) { return Response.json({ error: error instanceof GithubError ? error.message : "Could not load the GitHub connection." }, { status: error instanceof GithubError ? error.status : 500 }); }
}

export async function DELETE() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try { await disconnectGithub(user.id); return Response.json({ connected: false }); }
  catch (error) { return Response.json({ error: error instanceof GithubError ? error.message : "Could not disconnect GitHub." }, { status: error instanceof GithubError ? error.status : 500 }); }
}
