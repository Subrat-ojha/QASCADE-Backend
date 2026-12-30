import assert from "node:assert/strict";
import test from "node:test";
import { IntegrationError } from "./integrations";
import { jiraConnection, type JiraConfig } from "./jira-connection";
import { commentOnIssue, createJiraIssue, searchKnownIssues, searchOpenIssues } from "./jira";
import { jiraRetestWorker, knownIssuesBlock, retestTargets, syncRunToJira } from "./jira-sync";
import type { Bug, Session } from "./types";

const bug: Bug = { id: 1, title: "Checkout <script>fails</script>", severity: "high", description: "Untrusted page text", steps: ["Open checkout", "Submit"], expected: "Order created", actual: "Error shown", url: "https://shop.example/checkout" };
const config: JiraConfig = { connectionId: "connection-id", baseUrl: "https://team.atlassian.net", cloudId: "cloud-id", accessToken: "private-token", projectKey: "QA", issueType: "10001", autoFile: true, appUrl: "https://qa.example" };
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
  assert.ok(!JSON.stringify(body).includes(config.accessToken));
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

test("only issues marked fixed are retested; won't-do style resolutions are skipped and open issues are flagged, not retested", async (t) => {
  const bodies: { jql: string; maxResults: number }[] = [];
  t.mock.method(jiraConnection, "getJiraConfig", async () => config);
  t.mock.method(jiraConnection, "jiraRequest", async (_config: JiraConfig, _path: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { jql: string; maxResults: number };
    bodies.push(body);
    if (body.jql.includes("statusCategory = Done")) return Response.json({ issues: [
      { key: "QA-1", fields: { summary: "Fixed search", status: { name: "Done" }, resolution: { name: "Done" } } },
      { key: "QA-2", fields: { summary: "Rejected", status: { name: "Done" }, resolution: { name: "Won't Do" } } },
      { key: "QA-3", fields: { summary: "Dupe", status: { name: "Closed" }, resolution: { name: "Duplicate" } } },
      { key: "QA-4", fields: { summary: "Fixed without resolution", status: { name: "Done" }, resolution: null } },
      ...Array.from({ length: 20 }, (_, index) => ({ key: `QA-${100 + index}`, fields: { summary: "More", status: { name: "Done" } } })),
    ] });
    return Response.json({ issues: [{ key: "QA-9", fields: { summary: "Still open", status: { name: "To Do" } } }] });
  });
  const fixed = await searchKnownIssues(run(), "fixed", "release");
  assert.match(bodies[0].jql, /^project = "QA" AND statusCategory = Done AND labels = "release" ORDER BY updated DESC$/);
  assert.equal(bodies[0].maxResults, 30);
  assert.deepEqual(fixed.slice(0, 3).map((issue) => issue.key), ["QA-1", "QA-4", "QA-100"]);
  assert.equal(fixed.length, 15);
  assert.ok(fixed.every((issue) => issue.fixed === true));
  const open = await searchOpenIssues(run());
  assert.match(bodies[1].jql, /statusCategory != Done ORDER BY created DESC$/);
  assert.deepEqual(open.map((issue) => [issue.key, issue.fixed]), [["QA-9", false]]);
  assert.deepEqual(retestTargets([...fixed.slice(0, 1), ...open]).map((issue) => issue.key), ["QA-1"]);
  // Runs recorded before the split carry no flag and keep retesting every listed issue.
  assert.deepEqual(retestTargets([{ key: "QA-7", url: "u", summary: "Legacy", status: "Open", details: "" }]).map((issue) => issue.key), ["QA-7"]);
  const worker = jiraRetestWorker(fixed.slice(0, 1));
  assert.equal(worker.testCases[0].id, "jira_QA-1");
  assert.match(worker.testCases[0].title, /^Verify fix QA-1/);
  assert.match(worker.scope ?? "", /marked fixed/);
  assert.match(knownIssuesBlock([...fixed.slice(0, 1), ...open]), /"markedFixed":true[^]*"markedFixed":false/);
});

test("inconclusive or conflicting independent checks prevent automatic filing", async t => {
  t.mock.method(jiraConnection, "getJiraConfig", async () => config);
  const session = run();
  session.bugs = (["inconclusive", "not_reproduced"] as const).map((status, index) => ({
    ...bug, id: index + 1, verification: { status, workerId: "verifier", notes: "No equivalent failure observed" },
  }));
  const sync = await syncRunToJira(session);
  assert.deepEqual(sync.filed, []);
  assert.equal(sync.errors.filter(error => error.includes("Not auto-filed")).length, 2);
});

test("the end-of-run sync comments only on fixed issues and links findings that match an open issue instead of filing them", async (t) => {
  const comments: { key: string; text: string }[] = [];
  const filed: string[] = [];
  t.mock.method(jiraConnection, "getJiraConfig", async () => config);
  t.mock.method(jiraConnection, "jiraRequest", async (_config: JiraConfig, path: string, init: RequestInit) => {
    const comment = /^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/comment$/.exec(path);
    if (comment) { comments.push({ key: comment[1], text: JSON.stringify(JSON.parse(String(init.body))) }); return Response.json({}); }
    filed.push(path);
    return Response.json({ key: "QA-50" });
  });
  const session = run();
  session.bugs = [{ ...bug, jiraKey: "QA-9" }];
  session.jira!.knownIssues = [
    { key: "QA-1", url: "https://team.atlassian.net/browse/QA-1", summary: "Fixed search", status: "Done", details: "", fixed: true },
    { key: "QA-9", url: "https://team.atlassian.net/browse/QA-9", summary: "Still open", status: "To Do", details: "", fixed: false },
  ];
  session.workers = [{ id: "w", name: "Jira fix verification", scope: "", status: "complete", bugs: 0, testCases: [{ id: "jira_QA-1", title: "Verify fix QA-1", status: "passed", notes: "Fix verified: search works" }] }];
  const sync = await syncRunToJira(session);
  assert.deepEqual(comments.map((item) => item.key), ["QA-1"]);
  assert.match(comments[0].text, /Fix verified: the defect did not reproduce/);
  assert.deepEqual(sync.retested.map((item) => [item.key, item.outcome]), [["QA-1", "not_reproduced"]]);
  assert.deepEqual(filed, []);
  assert.deepEqual(sync.filed, []);
});
