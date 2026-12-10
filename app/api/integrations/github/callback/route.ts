import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { finishGithubConnect, GithubError } from "@/lib/github";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  const params = new URL(request.url).searchParams;
  try {
    const destination = await finishGithubConnect(user.id, params.has("error") ? "" : params.get("code") ?? "", params.get("state") ?? "");
    return new Response(null, { status: 303, headers: { Location: `${destination}${destination.includes("?") ? "&" : "?"}github=connected`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    // Redirect only to destinations bound to the verified, consumed state.
    const destination = error instanceof GithubError ? error.returnTo : "/change-impact";
    return new Response(null, { status: 303, headers: { Location: `${destination}${destination.includes("?") ? "&" : "?"}github=error`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }
}
