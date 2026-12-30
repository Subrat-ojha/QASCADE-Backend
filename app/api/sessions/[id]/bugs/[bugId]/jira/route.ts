import { connection } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { claimJiraFiling, completeJiraFiling, createJiraIssue, getJiraLink, JiraError, releaseJiraFiling } from "@/lib/jira";
import { jiraConnection } from "@/lib/jira-connection";
import { IntegrationError } from "@/lib/integrations";
import { isSameOriginRequest } from "@/lib/request-origin";
import { getOwnedSession, sessionDir } from "@/lib/store";

type Context = { params: Promise<{ id: string; bugId: string }> };

async function ownedFinding(context: Context, ownerId: string) {
  const { id, bugId } = await context.params;
  if (!/^\d+$/.test(bugId) || !Number.isSafeInteger(Number(bugId))) return null;
  const session = await getOwnedSession(id, ownerId);
  const bug = session?.bugs.find((item) => item.id === Number(bugId));
  return session && bug ? { session, bug } : null;
}

export async function GET(_request: Request, context: Context) {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  const found = await ownedFinding(context, user.id);
  if (!found) return Response.json({ error: "Finding not found." }, { status: 404 });
  let jira: { configured: boolean; connected: boolean; projectKey?: string };
  try {
    const config = await jiraConnection.getJiraConfig(found.session);
    jira = { configured: true, connected: true, projectKey: config.projectKey };
  } catch (error) {
    if (!(error instanceof IntegrationError)) throw error;
    jira = { configured: false, connected: false };
  }
  const issue = await getJiraLink(found.session.id, found.bug.id);
  return Response.json({ ...jira, issue });
}

export async function POST(request: Request, context: Context) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const user = await requireUser();
  if (!user) return unauthorized();
  const found = await ownedFinding(context, user.id);
  if (!found) return Response.json({ error: "Finding not found." }, { status: 404 });
  try { await jiraConnection.getJiraConfig(found.session); }
  catch (error) {
    return Response.json({ error: error instanceof IntegrationError ? error.message : "Could not load your Jira connection." }, { status: error instanceof IntegrationError ? error.status : 500 });
  }
  const { session, bug } = found;

  const claim = await claimJiraFiling(session.id, bug.id, user.id);
  if (claim === "pending") return Response.json({ error: "A Jira issue for this finding is already being created. Refresh in a moment." }, { status: 409 });
  if (claim !== "claimed") return Response.json({ issue: claim, existing: true });

  // Screenshots live with the worker session that captured them; it must belong to the same user.
  const sourceId = bug.sourceSessionId ?? session.id;
  const source = sourceId === session.id ? session : await getOwnedSession(sourceId, user.id);
  let result: Awaited<ReturnType<typeof createJiraIssue>>;
  try {
    result = await createJiraIssue({
      bug: source ? bug : { ...bug, screenshot: undefined },
      session,
      requestedBy: user.name || user.email || user.id,
      screenshotDir: sessionDir(sourceId),
    });
  } catch (error) {
    await releaseJiraFiling(session.id, bug.id).catch(() => {});
    if (error instanceof JiraError || error instanceof IntegrationError) return Response.json({ error: error.message }, { status: error instanceof IntegrationError ? error.status : 502 });
    console.error("Could not create Jira issue:", error);
    return Response.json({ error: "Could not create the Jira issue." }, { status: 500 });
  }

  const issue = { key: result.key, url: result.url };
  try {
    await completeJiraFiling(session.id, bug.id, issue);
  } catch (error) {
    // The issue exists in Jira. Keep the pending claim so a retry cannot file a duplicate before it expires.
    console.error(`Created Jira issue ${issue.key} but could not record it:`, error);
    return Response.json({ issue, attachmentError: result.attachmentError, warning: `Created ${issue.key}, but QASCADE could not save the link. Do not file this finding again.` });
  }
  return Response.json({ issue, attachmentError: result.attachmentError });
}
