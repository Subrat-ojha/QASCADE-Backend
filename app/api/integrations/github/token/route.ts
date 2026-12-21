import { requireUser, unauthorized } from "@/lib/auth/guard";
import { saveGithubToken } from "@/lib/github";
import { IntegrationError } from "@/lib/integrations";

/** Connect GitHub with the signed-in user's own fine-grained personal access token. */
export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const body: unknown = await request.json().catch(() => null);
  try { return Response.json(await saveGithubToken(user.id, body)); }
  catch (error) { return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not connect GitHub with this token." }, { status: error instanceof IntegrationError ? error.status : 500 }); }
}
