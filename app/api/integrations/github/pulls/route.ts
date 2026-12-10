import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { listGithubPulls } from "@/lib/github";
import { IntegrationError } from "@/lib/integrations";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  const repository = new URL(request.url).searchParams.get("repository") ?? "";
  try { return Response.json({ pulls: await listGithubPulls(user.id, repository, request.signal) }); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not load GitHub pull requests." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}
