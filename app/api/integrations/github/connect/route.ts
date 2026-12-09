import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { beginGithubConnect, GithubError } from "@/lib/github";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.redirect(await beginGithubConnect(user.id), 303); }
  catch (error) { return Response.json({ error: error instanceof GithubError ? error.message : "Could not begin the GitHub connection." }, { status: error instanceof GithubError ? error.status : 500 }); }
}
