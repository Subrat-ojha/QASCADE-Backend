import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { beginSlackConnect } from "@/lib/slack";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    return new Response(null, { status: 303, headers: { Location: await beginSlackConnect(user.id), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch {
    return new Response(null, { status: 303, headers: { Location: "/settings?tab=integrations&slack=error", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }
}
