import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { listGithubRepositories } from "@/lib/github";
import { IntegrationError } from "@/lib/integrations";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.json({ repositories: await listGithubRepositories(user.id, request.signal, new URL(request.url).searchParams.get("all") === "1") }); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not load GitHub repositories." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}
