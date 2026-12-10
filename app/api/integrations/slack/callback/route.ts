import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { finishSlackConnect } from "@/lib/slack";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  const params = new URL(request.url).searchParams;
  try {
    await finishSlackConnect(user.id, params.get("code") ?? "", params.get("state") ?? "", params.has("error"));
    return new Response(null, { status: 303, headers: { Location: "/settings?tab=integrations&slack=connected", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch {
    // Do not expose provider errors, authorization codes, or OAuth state in the redirect.
    return new Response(null, { status: 303, headers: { Location: "/settings?tab=integrations&slack=error", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }
}
