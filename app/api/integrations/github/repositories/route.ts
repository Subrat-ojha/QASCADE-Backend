import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { GithubError, listGithubRepositories } from "@/lib/github";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ repositories: await listGithubRepositories(user.id, request.signal) }); }
  catch (error) { return Response.json({ error: error instanceof GithubError ? error.message : "Could not load GitHub repositories." }, { status: error instanceof GithubError ? error.status : 500 }); }
}
