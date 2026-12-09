import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { finishGithubConnect } from "@/lib/github";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  const params = new URL(request.url).searchParams;
  try {
    if (params.has("error")) throw new Error("GitHub authorization was declined.");
    await finishGithubConnect(user.id, params.get("code") ?? "", params.get("state") ?? "");
    return new Response(null, { status: 303, headers: { Location: "/change-impact?github=connected", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch {
    // Never echo provider errors, state, or authorization codes into redirect URLs.
    return new Response(null, { status: 303, headers: { Location: "/change-impact?github=error", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }
}
