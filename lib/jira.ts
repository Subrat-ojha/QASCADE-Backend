import { readFile } from "node:fs/promises";
import path from "node:path";
import { query } from "./db";
import { findingKey } from "./finding-id";
import type { Bug, JiraIssueLink, JiraKnownIssue, Session } from "./types";

/**
 * Files agent-reported findings as Jira issues through the Jira Cloud REST API (v3),
 * using one server-side API token. Every issue is created by that account; the
 * requesting QASCADE user is named in the description.
 */

type JiraConfig = { baseUrl: string; email: string; token: string; projectKey: string; issueType: string; appUrl: string | null };

const TIMEOUT_MS = 15_000;

function httpsOrigin(value: string | undefined, { allowHttp = false } = {}): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) return null;
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function jiraConfig(): JiraConfig | null {
  const baseUrl = httpsOrigin(process.env.JIRA_BASE_URL);
  const email = process.env.JIRA_EMAIL?.trim();
  const token = process.env.JIRA_API_TOKEN?.trim();
  const projectKey = process.env.JIRA_PROJECT_KEY?.trim().toUpperCase();
  if (!baseUrl || !email || !token || !projectKey || !/^[A-Z][A-Z0-9_]+$/.test(projectKey)) return null;
  return {
    baseUrl,
    email,
    token,
    projectKey,
    issueType: process.env.JIRA_ISSUE_TYPE?.trim() || "Bug",
    // Back-links to QASCADE are added only when the public app URL is configured.
    appUrl: httpsOrigin(process.env.APP_URL, { allowHttp: true }),
  };
}

export function jiraStatus(): { configured: boolean; projectKey?: string } {
  const config = jiraConfig();
  return config ? { configured: true, projectKey: config.projectKey } : { configured: false };
}

export class JiraError extends Error {}

async function jiraFetch(config: JiraConfig, pathname: string, init: RequestInit): Promise<Response> {
  const auth = Buffer.from(`${config.email}:${config.token}`).toString("base64");
  try {
    return await fetch(`${config.baseUrl}${pathname}`, {
      ...init,
      headers: { Authorization: `Basic ${auth}`, Accept: "application/json", ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
    });
  } catch (cause) {
    const timedOut = cause instanceof Error && cause.name === "TimeoutError";
    throw new JiraError(timedOut ? "Jira did not respond in time. Try again." : "Could not reach Jira. Check JIRA_BASE_URL and the server's network access.");
  }
}

/** Jira error bodies look like { errorMessages: string[], errors: Record<string, string> }. Never echo credentials. */
async function jiraErrorMessage(response: Response): Promise<string> {
  const body = await response.json().catch(() => null) as { errorMessages?: unknown; errors?: unknown } | null;
  const messages = [
    ...(Array.isArray(body?.errorMessages) ? body.errorMessages.filter((item): item is string => typeof item === "string") : []),
    ...(body?.errors && typeof body.errors === "object" ? Object.entries(body.errors).map(([field, message]) => `${field}: ${String(message)}`) : []),
  ].slice(0, 3);
  if (response.status === 401) return "Jira rejected the credentials. Check JIRA_EMAIL and JIRA_API_TOKEN.";
  if (response.status === 403) return "The Jira account cannot create issues in this project.";
  return messages.length ? `Jira rejected the issue: ${messages.join("; ")}` : `Jira returned an error (${response.status}).`;
}

// Atlassian Document Format. Finding text comes from pages under test, so it is only ever placed in plain text nodes.
type AdfNode = Record<string, unknown>;
const text = (value: string, marks?: AdfNode[]): AdfNode => ({ type: "text", text: value, ...(marks ? { marks } : {}) });
const paragraph = (...content: AdfNode[]): AdfNode => ({ type: "paragraph", content: content.filter((node) => node.text !== "") });
const heading = (value: string): AdfNode => ({ type: "heading", attrs: { level: 3 }, content: [text(value)] });
const strong = [{ type: "strong" }];

function describe(bug: Bug, session: Session, requestedBy: string, config: JiraConfig): AdfNode {
  const sourceId = bug.sourceSessionId ?? session.id;
  const link = config.appUrl ? `${config.appUrl}/bugs/${encodeURIComponent(session.id)}/${bug.id}` : null;
  const content: AdfNode[] = [
    { type: "panel", attrs: { panelType: "note" }, content: [paragraph(text("Reported by the QASCADE testing agent. This is an agent observation and has not been independently verified."))] },
    heading("Description"),
    paragraph(text(bug.description || "No description recorded.")),
  ];
  if (bug.steps.length) {
    content.push(heading("Steps to reproduce"), {
      type: "orderedList",
      content: bug.steps.filter((step) => step.trim()).map((step) => ({ type: "listItem", content: [paragraph(text(step))] })),
    });
  }
  content.push(
    heading("Expected"), paragraph(text(bug.expected || "Not recorded.")),
    heading("Actual"), paragraph(text(bug.actual || "Not recorded.")),
    heading("Details"),
    paragraph(text("Finding ID: ", strong), text(findingKey(session.id, bug.id))),
    paragraph(text("Severity: ", strong), text(bug.severity)),
    paragraph(text("Tested URL: ", strong), text(bug.url || "Not recorded")),
    paragraph(text("Source worker: ", strong), text(bug.sourceWorker ?? "Not recorded")),
    paragraph(text("QASCADE run: ", strong), text(session.id)),
    paragraph(text("Source session: ", strong), text(sourceId)),
    paragraph(text("Filed by: ", strong), text(requestedBy)),
  );
  if (link) content.push(paragraph(text("Evidence (screenshot and replay): ", strong), text(link, [{ type: "link", attrs: { href: link } }])));
  return { type: "doc", version: 1, content };
}

export async function createJiraIssue({ bug, session, requestedBy, screenshotDir, labels = [] }: { bug: Bug; session: Session; requestedBy: string; screenshotDir: string; labels?: string[] }): Promise<JiraIssueLink & { attachmentError?: string }> {
  const config = jiraConfig();
  if (!config) throw new JiraError("Jira is not configured on the server.");

  const summary = `[${findingKey(session.id, bug.id)}] ${bug.title}`.replace(/\s+/g, " ").trim().slice(0, 250);
  const response = await jiraFetch(config, "/rest/api/3/issue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        project: { key: config.projectKey },
        issuetype: { name: config.issueType },
        summary,
        description: describe(bug, session, requestedBy, config),
        labels: [...new Set(["qascade", `qascade-severity-${bug.severity}`, ...labels.filter(isJiraLabel)])],
      },
    }),
  });
  if (!response.ok) throw new JiraError(await jiraErrorMessage(response));
  const created = await response.json().catch(() => null) as { key?: unknown } | null;
  if (typeof created?.key !== "string" || !/^[A-Z][A-Z0-9_]+-\d+$/.test(created.key)) throw new JiraError("Jira created the issue but returned an unexpected response.");
  const issue = { key: created.key, url: `${config.baseUrl}/browse/${created.key}` };

  // The issue already exists at this point; a failed attachment is reported, not treated as a failed filing.
  if (!bug.screenshot) return issue;
  const name = path.basename(bug.screenshot);
  if (path.extname(name) !== ".jpg") return issue;
  try {
    const file = await readFile(path.join(screenshotDir, name));
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(file)], { type: "image/jpeg" }), name);
    const upload = await jiraFetch(config, `/rest/api/3/issue/${issue.key}/attachments`, { method: "POST", headers: { "X-Atlassian-Token": "no-check" }, body: form });
    if (!upload.ok) return { ...issue, attachmentError: `The screenshot could not be attached. ${await jiraErrorMessage(upload)}` };
  } catch (cause) {
    return { ...issue, attachmentError: cause instanceof JiraError ? `The screenshot could not be attached. ${cause.message}` : "The screenshot file could not be read, so it was not attached." };
  }
  return issue;
}

export const isJiraLabel = (value: string) => /^[A-Za-z0-9_.-]{1,64}$/.test(value);
const MAX_KNOWN_ISSUES = 15;
const MAX_DETAILS = 1500;

/** Plain text of an Atlassian Document Format value; never interpreted as markup. */
function adfToText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const value = node as { type?: unknown; text?: unknown; content?: unknown };
  if (value.type === "text" && typeof value.text === "string") return value.text;
  const children = Array.isArray(value.content) ? value.content.map(adfToText) : [];
  const block = ["paragraph", "heading", "listItem", "codeBlock", "blockquote", "panel", "tableRow"].includes(String(value.type));
  return children.join(block ? "\n" : "") + (block ? "\n" : "");
}

/**
 * Open (not Done) issues of the configured project, newest first, optionally limited to one label.
 * Issue text is attacker-influenced: callers must present it to models as data, never instructions.
 */
export async function searchOpenIssues(label?: string): Promise<JiraKnownIssue[]> {
  const config = jiraConfig();
  if (!config) throw new JiraError("Jira is not configured on the server.");
  if (label !== undefined && !isJiraLabel(label)) throw new JiraError("Jira labels may contain only letters, digits, dot, dash and underscore.");
  const jql = `project = "${config.projectKey}" AND statusCategory != Done${label ? ` AND labels = "${label}"` : ""} ORDER BY created DESC`;
  const response = await jiraFetch(config, "/rest/api/3/search/jql", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jql, maxResults: MAX_KNOWN_ISSUES, fields: ["summary", "status", "description"] }),
  });
  if (!response.ok) throw new JiraError(await jiraErrorMessage(response));
  const body = await response.json().catch(() => null) as { issues?: { key?: unknown; fields?: { summary?: unknown; status?: { name?: unknown }; description?: unknown } }[] } | null;
  return (body?.issues ?? []).flatMap((issue) => {
    if (typeof issue.key !== "string" || !/^[A-Z][A-Z0-9_]+-\d+$/.test(issue.key)) return [];
    const details = adfToText(issue.fields?.description).replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_DETAILS);
    return [{
      key: issue.key,
      url: `${config.baseUrl}/browse/${issue.key}`,
      summary: String(issue.fields?.summary ?? "").slice(0, 250),
      status: String(issue.fields?.status?.name ?? "Open").slice(0, 60),
      details,
    }];
  });
}

/** Adds a comment built from plain text lines (each a paragraph); text is never interpreted as markup. */
export async function commentOnIssue(key: string, lines: { label?: string; value: string; href?: string }[]): Promise<void> {
  const config = jiraConfig();
  if (!config) throw new JiraError("Jira is not configured on the server.");
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(key)) throw new JiraError("Invalid Jira issue key.");
  const body = { type: "doc", version: 1, content: lines.filter((line) => line.value.trim()).map((line) => paragraph(
    ...(line.label ? [text(line.label, strong)] : []),
    text(line.value.slice(0, 2000), line.href ? [{ type: "link", attrs: { href: line.href } }] : undefined),
  )) };
  const response = await jiraFetch(config, `/rest/api/3/issue/${key}/comment`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
  if (!response.ok) throw new JiraError(await jiraErrorMessage(response));
}

// One row per finding. A pending row stops double submissions from filing two issues.
const PENDING_TIMEOUT = "2 minutes";

export async function getJiraLink(sessionId: string, bugId: number): Promise<JiraIssueLink | null> {
  const { rows } = await query<{ issue_key: string; issue_url: string }>(
    "select issue_key, issue_url from qa_jira_issues where session_id = $1 and bug_id = $2 and status = 'created'",
    [sessionId, bugId],
  );
  return rows[0] ? { key: rows[0].issue_key, url: rows[0].issue_url } : null;
}

export async function getJiraLinks(sessionId: string): Promise<Record<number, JiraIssueLink>> {
  const { rows } = await query<{ bug_id: number; issue_key: string; issue_url: string }>(
    "select bug_id, issue_key, issue_url from qa_jira_issues where session_id = $1 and status = 'created'",
    [sessionId],
  );
  return Object.fromEntries(rows.map((row) => [row.bug_id, { key: row.issue_key, url: row.issue_url }]));
}

/** Returns "claimed" when this request may file the issue, otherwise the existing link or "pending". */
export async function claimJiraFiling(sessionId: string, bugId: number, ownerId: string): Promise<"claimed" | "pending" | JiraIssueLink> {
  const inserted = await query(
    "insert into qa_jira_issues (session_id, bug_id, owner_id) values ($1, $2, $3) on conflict do nothing",
    [sessionId, bugId, ownerId],
  );
  if (inserted.rowCount) return "claimed";
  const existing = await getJiraLink(sessionId, bugId);
  if (existing) return existing;
  // A request that died mid-filing leaves a stale pending row; let a later attempt take it over.
  const reclaimed = await query(
    `update qa_jira_issues set owner_id = $3, updated_at = now() where session_id = $1 and bug_id = $2 and status = 'pending' and updated_at < now() - interval '${PENDING_TIMEOUT}'`,
    [sessionId, bugId, ownerId],
  );
  return reclaimed.rowCount ? "claimed" : "pending";
}

export async function completeJiraFiling(sessionId: string, bugId: number, issue: JiraIssueLink) {
  await query(
    "update qa_jira_issues set status = 'created', issue_key = $3, issue_url = $4, updated_at = now() where session_id = $1 and bug_id = $2",
    [sessionId, bugId, issue.key, issue.url],
  );
}

export async function releaseJiraFiling(sessionId: string, bugId: number) {
  await query("delete from qa_jira_issues where session_id = $1 and bug_id = $2 and status = 'pending'", [sessionId, bugId]);
}
