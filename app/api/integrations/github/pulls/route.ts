import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { GithubError, listGithubPulls } from "@/lib/github";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  const repository = new URL(request.url).searchParams.get("repository") ?? "";
  try { return Response.json({ pulls: await listGithubPulls(user.id, repository, request.signal) }); }
  catch (error) { return Response.json({ error: error instanceof GithubError ? error.message : "Could not load GitHub pull requests." }, { status: error instanceof GithubError ? error.status : 500 }); }
}
