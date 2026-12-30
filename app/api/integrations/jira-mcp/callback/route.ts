import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { jiraMcp } from "@/lib/jira-mcp";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  let result: "connected" | "error";
  try {
    await jiraMcp.finish(user.id, new URL(request.url).searchParams);
    result = "connected";
  } catch { result = "error"; }
  return new Response(null, { status: 303, headers: {
    Location: `/settings?tab=integrations&jira-mcp=${result}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  } });
}
