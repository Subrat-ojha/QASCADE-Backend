import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { beginGithubConnect } from "@/lib/github";
import { IntegrationError } from "@/lib/integrations";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return Response.redirect(await beginGithubConnect(user.id, new URL(request.url).searchParams.get("returnTo") ?? undefined), 303); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not begin the GitHub connection." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}
