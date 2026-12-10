import { connection } from "next/server";
import { getRuntimeDefaults } from "@/lib/agent";
import { jiraConnection } from "@/lib/jira-connection";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { llmPricing } from "@/lib/pricing";
import type { RuntimeInfo } from "@/lib/types";

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  const jira = await jiraConnection.getJiraConnection(user.id);
  const runtime: RuntimeInfo = {
    configured: Boolean(process.env.LLM_API_KEY),
    browser: "Chromium",
    ...getRuntimeDefaults(),
    fixtures: [],
    jira: { configured: jira.connected, projectKey: jira.projectKey, autoFile: jira.autoFile },
    pricing: llmPricing(),
  };
  return Response.json(runtime);
}
