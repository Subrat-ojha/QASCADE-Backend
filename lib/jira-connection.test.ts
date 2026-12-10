import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { lookup } from "node:dns/promises";
import test from "node:test";
import type { query } from "./db";
import { createIntegrationStore, IntegrationError } from "./integrations";
import { createJiraConnection, jiraOrigin } from "./jira-connection";
import type { JiraRunConfig } from "./types";

const TOKEN = "private-jira-token-not-for-browser";
const details = { baseUrl: "https://team.atlassian.net", email: "alice@example.com", token: TOKEN, projectKey: "QA", issueType: "10001", autoFile: true };
type Row = { id: string; owner_id: string; provider: string; external_account_id: string; display_name: string; ciphertext: string; config: unknown };
type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>;

function fixture(handler?: Handler, addresses = ["93.184.216.34"]) {
  const rows = new Map<string, Row>();
  const states = new Map<string, { owner: string; provider: string; consumed: boolean }>();
  const calls: { url: URL; init?: RequestInit }[] = [];
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", INTEGRATIONS_KEY: "dedicated-test-integration-key-at-least-32-chars", APP_URL: "https://qa.example", JIRA_BASE_URL: details.baseUrl, JIRA_EMAIL: details.email, JIRA_API_TOKEN: TOKEN, JIRA_PROJECT_KEY: "SHARED" };
  const db = (async (sql: string, values: unknown[] = []) => {
    const key = `${values[0]}:${values[1]}`;
    if (sql.startsWith("with attempt as")) {
      const state = states.get(String(values[6]));
      if (!state?.consumed || state.owner !== values[0] || state.provider !== values[1]) return { rows: [], rowCount: 0 };
      states.delete(String(values[6]));
      const old = rows.get(key);
      const row: Row = { id: old && old.external_account_id === values[2] ? old.id : randomUUID(), owner_id: String(values[0]), provider: String(values[1]), external_account_id: String(values[2]), display_name: String(values[3]), ciphertext: String(values[4]), config: JSON.parse(String(values[5])) };
      rows.set(key, row);
      return { rows: [{ id: row.id }], rowCount: 1 };
    }
    if (sql.startsWith("select ")) return { rows: rows.has(key) ? [rows.get(key)!] : [], rowCount: rows.has(key) ? 1 : 0 };
    if (sql.startsWith("with removed as")) {
      const row = rows.get(key);
      if (row?.ciphertext !== values[2]) return { rows: [], rowCount: 0 };
      rows.delete(key);
      for (const [hash, state] of states) if (state.owner === values[0] && state.provider === values[1]) states.delete(hash);
      return { rows: [{ owner_id: values[0] }], rowCount: 1 };
    }
    if (sql.startsWith("with expected as")) {
      const absent = !rows.has(key);
      if (absent) for (const [hash, state] of states) if (state.owner === values[0] && state.provider === values[1]) states.delete(hash);
      return { rows: [{ absent }], rowCount: 1 };
    }
    if (sql.startsWith("delete from qa_integration_oauth_states")) {
      for (const [hash, state] of states) if (state.owner === values[0] && state.provider === values[1]) states.delete(hash);
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith("insert into qa_integration_oauth_states")) {
      states.set(String(values[0]), { owner: String(values[1]), provider: String(values[2]), consumed: false });
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith("update qa_integration_oauth_states")) {
      const state = states.get(String(values[0]));
      if (!state || state.consumed || state.owner !== values[1] || state.provider !== values[2]) return { rows: [], rowCount: 0 };
      state.consumed = true;
      return { rows: [{ verifier: "verifier", return_to: "/settings?tab=integrations" }], rowCount: 1 };
    }
    throw new Error(`Unexpected database request: ${sql}`);
  }) as typeof query;
  const store = createIntegrationStore({ query: db, env });
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    if (handler) return handler(url, init);
    if (url.pathname.endsWith("/myself")) return Response.json({ accountId: "account-alice", displayName: "Alice", active: true });
    if (url.pathname.endsWith("/project/search")) return Response.json({ values: [{ key: "QA", name: "Quality" }, { key: "NEXT", name: "Next" }], isLast: true });
    if (url.pathname.endsWith("/issuetypes")) return Response.json({ issueTypes: [{ id: "10001", name: "Bug" }, { id: "10002", name: "Sub-task", subtask: true }], total: 2 });
    throw new Error(`Unexpected network request: ${url.href}`);
  }) as typeof fetch;
  const dns = (async () => addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }))) as unknown as typeof lookup;
  const integration = createJiraConnection({ store, fetch: fakeFetch, lookup: dns, env });
  return { integration, store, rows, calls, env };
}

function snapshot(config: { connectionId: string; baseUrl: string; projectKey: string; issueType: string }): JiraRunConfig {
  return { retestKnown: true, autoFile: true, connectionId: config.connectionId, baseUrl: config.baseUrl, projectKey: config.projectKey, issueType: config.issueType };
}

test("Jira only accepts HTTPS Atlassian site origins without credentials, ports, or alternate targets", async () => {
  assert.equal(jiraOrigin(" https://TEAM.atlassian.net/ "), details.baseUrl);
  for (const value of ["http://team.atlassian.net", "https://team.atlassian.net:443", "https://team.atlassian.net:8443", "https://alice:secret@team.atlassian.net", "https://team.atlassian.net/path", "https://team.atlassian.net/?x=1", "https://team.atlassian.net#x", "https://team.atlassian.net.evil.test", "https://evil.test/team.atlassian.net", "https://127.0.0.1", "https://team.atlassian.net\\@evil.test", "https://a.b.atlassian.net", "https://team.atlassian.net\n.evil.test"]) {
    const f = fixture();
    await assert.rejects(f.integration.validateJiraConnection("alice", { ...details, baseUrl: value }), IntegrationError);
    assert.equal(f.calls.length, 0);
  }
  for (const address of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.0.1", "192.0.2.1", "::1", "fd00::1", "::ffff:127.0.0.1", "2001:db8::1", "2002:a00:1::1"]) {
    const f = fixture(undefined, ["93.184.216.34", address]);
    await assert.rejects(f.integration.validateJiraConnection("alice", details), /private or reserved/);
    assert.equal(f.calls.length, 0);
  }
});

test("discovery verifies the account, paginates selectable projects/types, and never saves credentials", async () => {
  const f = fixture((url) => {
    if (url.pathname.endsWith("/myself")) return Response.json({ accountId: "account", active: true });
    const start = Number(url.searchParams.get("startAt"));
    if (url.pathname.endsWith("/project/search")) return Response.json({ values: [start ? { key: "NEXT", name: "Next" } : { key: "QA", name: "Quality" }], total: 2 });
    if (url.pathname.includes("/QA/")) return Response.json({ issueTypes: [start ? { id: "10002", name: "Task" } : { id: "10001", name: "Bug" }], total: 2 });
    return Response.json({ issueTypes: [{ id: "10003", name: "Child", subtask: true }], total: 1 });
  });
  const result = await f.integration.validateJiraConnection("alice", details);
  assert.deepEqual(result, { projects: [{ key: "QA", name: "Quality", issueTypes: [{ id: "10001", name: "Bug" }, { id: "10002", name: "Task" }] }] });
  assert.equal(f.rows.size, 0);
  assert.equal(f.calls[0].url.pathname, "/rest/api/3/myself");
  assert.ok(!JSON.stringify(result).includes(TOKEN));
  for (const call of f.calls) {
    assert.equal(call.init?.redirect, "error");
    assert.equal(call.init?.cache, "no-store");
    assert.equal(new Headers(call.init?.headers).get("Authorization"), `Basic ${Buffer.from(`${details.email}:${TOKEN}`).toString("base64")}`);
  }
});

test("connections isolate owners and freeze the queued run project/type without preserving disconnected credentials", async () => {
  const f = fixture();
  await assert.rejects(f.integration.getJiraConfig({ ownerId: "alice" }), /Connect your Jira account/);
  await f.integration.saveJiraConnection("alice", details);
  await f.integration.saveJiraConnection("bob", { ...details, email: "bob@example.com" });
  const config = await f.integration.getJiraConfig({ ownerId: "alice" });
  const run = { ownerId: "alice", jira: snapshot(config) };
  const status = await f.integration.getJiraConnection("alice");
  assert.equal(status.connected, true);
  assert.equal(status.email, details.email);
  assert.ok(!JSON.stringify(status).includes(TOKEN));
  assert.ok(!f.rows.get("alice:jira")!.ciphertext.includes(TOKEN));
  await assert.rejects(f.integration.getJiraConfig({ ownerId: "bob", jira: run.jira }), /changed or was disconnected/);
  await f.integration.saveJiraConnection("alice", { ...details, projectKey: "NEXT", autoFile: false });
  assert.equal((await f.integration.getJiraConfig(run)).projectKey, "QA");
  assert.equal((await f.integration.getJiraConfig({ ownerId: "alice" })).projectKey, "NEXT");
  await f.integration.saveJiraConnection("alice", { ...details, baseUrl: "https://other.atlassian.net" });
  await assert.rejects(f.integration.getJiraConfig(run), /changed or was disconnected/);
  await f.integration.disconnectJira("alice");
  await assert.rejects(f.integration.getJiraConfig(run), /Connect your Jira account/);
  assert.equal((await f.integration.getJiraConnection("bob")).connected, true);
  await f.integration.saveJiraConnection("alice", details);
  await assert.rejects(f.integration.getJiraConfig(run), /changed or was disconnected/);
});

test("disconnect during Jira validation cannot resurrect absent or existing credentials", async () => {
  for (const existing of [false, true]) {
    let disconnect = !existing;
    const f = fixture(async (url) => {
      if (disconnect && url.pathname.endsWith("/myself")) {
        disconnect = false;
        await f.integration.disconnectJira("alice");
      }
      if (url.pathname.endsWith("/myself")) return Response.json({ accountId: "account-alice", displayName: "Alice", active: true });
      if (url.pathname.endsWith("/project/search")) return Response.json({ values: [{ key: "QA", name: "Quality" }], isLast: true });
      return Response.json({ issueTypes: [{ id: "10001", name: "Bug" }], total: 1 });
    });
    if (existing) { await f.integration.saveJiraConnection("alice", details); disconnect = true; }
    await assert.rejects(f.integration.saveJiraConnection("alice", details), /disconnected|changed/);
    assert.equal(f.rows.has("alice:jira"), false);
  }
});

test("blank tokens reuse only the owner's same site/email and invalid selections never replace saved settings", async () => {
  const f = fixture();
  await f.integration.saveJiraConnection("alice", details);
  const before = f.rows.get("alice:jira")!.ciphertext;
  const discovered = await f.integration.validateJiraConnection("alice", { ...details, token: "" });
  assert.equal(discovered.projects[0].key, "QA");
  await f.integration.saveJiraConnection("alice", { ...details, token: "", projectKey: "NEXT", autoFile: false });
  assert.equal((await f.integration.getJiraConnection("alice")).projectKey, "NEXT");
  assert.notEqual(f.rows.get("alice:jira")!.ciphertext, before);
  for (const input of [{ ...details, token: "", email: "other@example.com" }, { ...details, token: "", baseUrl: "https://other.atlassian.net" }]) {
    await assert.rejects(f.integration.validateJiraConnection("alice", input), /Enter a Jira API token/);
  }
  await assert.rejects(f.integration.validateJiraConnection("bob", { ...details, token: "" }), /Enter a Jira API token/);
  for (const input of [{ ...details, projectKey: "UNKNOWN" }, { ...details, issueType: "10002" }, { ...details, autoFile: "true" }]) {
    await assert.rejects(f.integration.saveJiraConnection("alice", input), IntegrationError);
    assert.equal((await f.integration.getJiraConnection("alice")).projectKey, "NEXT");
  }
  await f.integration.disconnectJira("alice");
  await assert.rejects(f.integration.saveJiraConnection("alice", { ...details, token: "" }), /Enter a Jira API token/);
});

test("unreadable Jira credentials are recoverable without hiding runtime status", async () => {
  const f = fixture();
  await f.integration.saveJiraConnection("alice", details);
  f.rows.get("alice:jira")!.ciphertext = "not-decryptable";
  assert.deepEqual(await f.integration.getJiraConnection("alice"), { configured: true, connected: false, recoveryRequired: true });
  await f.integration.disconnectJira("alice");
  assert.equal(f.rows.has("alice:jira"), false);
});

test("redirects, provider bodies, inactive accounts, and malformed pagination cannot leak secrets or save a connection", async () => {
  for (const response of [new Response(null, { status: 302, headers: { Location: "http://127.0.0.1" } }), Response.json({ errorMessages: [TOKEN] }, { status: 401 }), Response.json({ errors: { token: TOKEN } }, { status: 500 }), Response.json({ accountId: "account", active: false })]) {
    const f = fixture(() => response);
    await assert.rejects(f.integration.saveJiraConnection("alice", details), (error: unknown) => error instanceof IntegrationError && !error.message.includes(TOKEN));
    assert.equal(f.calls.length, 1);
    assert.equal(f.rows.size, 0);
  }
  const f = fixture((url) => url.pathname.endsWith("/myself") ? Response.json({ accountId: "account", active: true }) : Response.json({ values: [], total: 1 }));
  await assert.rejects(f.integration.saveJiraConnection("alice", details), /pagination/);
  assert.equal(f.rows.size, 0);
  const unavailable = fixture();
  delete unavailable.env.INTEGRATIONS_KEY;
  assert.deepEqual(await unavailable.integration.getJiraConnection("alice"), { configured: false, connected: false });
  await assert.rejects(unavailable.integration.saveJiraConnection("alice", details), /encryption key/);
  assert.equal(unavailable.calls.length, 0);
});
