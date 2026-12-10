import assert from "node:assert/strict";
import test from "node:test";
import { IntegrationError } from "./integrations";
import { jiraConnection, type JiraConfig } from "./jira-connection";
import { commentOnIssue, createJiraIssue, searchOpenIssues } from "./jira";
import { syncRunToJira } from "./jira-sync";
import type { Bug, Session } from "./types";

const bug: Bug = { id: 1, title: "Checkout <script>fails</script>", severity: "high", description: "Untrusted page text", steps: ["Open checkout", "Submit"], expected: "Order created", actual: "Error shown", url: "https://shop.example/checkout" };
const config: JiraConfig = { connectionId: "connection-id", baseUrl: "https://team.atlassian.net", email: "owner@example.com", token: "private-token", projectKey: "QA", issueType: "10001", autoFile: true, appUrl: "https://qa.example" };
function run(): Session {
  return { id: "run-id", ownerId: "owner", prompt: "Test checkout", createdAt: 1, status: "complete", events: [], bugs: [bug], videos: [], jira: { retestKnown: true, autoFile: true, connectionId: config.connectionId, baseUrl: config.baseUrl, projectKey: config.projectKey, issueType: config.issueType } };
}

test("filing uses an issue type ID and text-only evidence, and never sends credentials inside issue content", async (t) => {
  const requests: { path: string; body: unknown }[] = [];
  t.mock.method(jiraConnection, "getJiraConfig", async () => config);
  t.mock.method(jiraConnection, "jiraRequest", async (_config: JiraConfig, path: string, init: RequestInit) => {
    requests.push({ path, body: JSON.parse(String(init.body)) });
    return Response.json({ key: "QA-42" });
  });
  const issue = await createJiraIssue({ bug, session: run(), requestedBy: "Owner", screenshotDir: ".", labels: ["release", "bad label"] });
  assert.deepEqual(issue, { key: "QA-42", url: "https://team.atlassian.net/browse/QA-42" });
  const body = requests[0].body as { fields: { project: unknown; issuetype: unknown; labels: string[]; description: unknown } };
  assert.deepEqual(body.fields.project, { key: "QA" });
  assert.deepEqual(body.fields.issuetype, { id: "10001" });
  assert.deepEqual(body.fields.labels, ["qascade", "qascade-severity-high", "release"]);
  assert.ok(JSON.stringify(body.fields.description).includes("Untrusted page text"));
  assert.ok(!JSON.stringify(body).includes(config.token));
});

test("a disconnected run cannot search, comment, file, or trigger model duplicate matching", async (t) => {
  const session = run();
  session.jira!.knownIssues = [{ key: "QA-1", url: "https://team.atlassian.net/browse/QA-1", summary: "Old issue", status: "Open", details: "Try checkout" }];
  t.mock.method(jiraConnection, "getJiraConfig", async () => { throw new IntegrationError("Connection disconnected.", 409); });
  const request = t.mock.method(jiraConnection, "jiraRequest", async () => { throw new Error("No outbound Jira request is allowed"); });
  await assert.rejects(searchOpenIssues(session), /disconnected/);
  await assert.rejects(commentOnIssue(session, "QA-1", [{ value: "Retest" }]), /disconnected/);
  await assert.rejects(createJiraIssue({ bug, session, requestedBy: "Owner", screenshotDir: "." }), /disconnected/);
  const sync = await syncRunToJira(session);
  assert.deepEqual(sync.filed, []);
  assert.deepEqual(sync.retested, []);
  assert.match(sync.errors[0], /connection is unavailable or changed/);
  assert.equal(request.mock.calls.length, 0);
});

test("Jira search and comments cannot cross the run's project boundary", async (t) => {
  const paths: string[] = [];
  t.mock.method(jiraConnection, "getJiraConfig", async () => config);
  t.mock.method(jiraConnection, "jiraRequest", async (_config: JiraConfig, path: string) => {
    paths.push(path);
    return Response.json({ issues: [{ key: "OTHER-1", fields: { summary: "Other project" } }, { key: "QA-1", fields: { summary: "Our issue", status: { name: "Open" } } }] });
  });
  await assert.rejects(commentOnIssue(run(), "OTHER-1", [{ value: "Retest" }]), /this run's project/);
  assert.equal(paths.length, 0);
  await assert.rejects(searchOpenIssues(run(), 'bad" OR project=OTHER'), /Jira labels/);
  assert.equal(paths.length, 0);
  const issues = await searchOpenIssues(run(), "release");
  assert.deepEqual(issues.map((issue) => issue.key), ["QA-1"]);
});
