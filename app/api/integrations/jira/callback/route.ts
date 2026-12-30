import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { jiraConnection } from "@/lib/jira-connection";

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  const params = new URL(request.url).searchParams;
  let result: string;
  try {
    await jiraConnection.finishJiraConnect(user.id, params.has("error") ? "" : params.get("code") ?? "", params.get("state") ?? "");
    result = "connected";
  } catch { result = "error"; }
  return new Response(null, { status: 303, headers: { Location: `/settings?tab=integrations&jira=${result}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
