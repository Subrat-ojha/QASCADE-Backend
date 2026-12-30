import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { query } from "./db";
import { createIntegrationStore, IntegrationError } from "./integrations";
import { createJiraConnection } from "./jira-connection";

const TOKEN = "private-jira-token-not-for-browser";
const REFRESH = "private-rotating-grant";
const details = { cloudId: "team-id", projectKey: "QA", issueType: "10001", autoFile: true };
const sites = [{ id: details.cloudId, url: "https://team.atlassian.net" }, { id: "other-id", url: "https://other.atlassian.net" }];
const scopes = ["read:jira-user", "read:jira-work", "write:jira-work"];
type Row = { id: string; owner_id: string; provider: string; external_account_id: string; display_name: string; ciphertext: string; config: unknown };
type Handler = (url: URL, init?: RequestInit) => Response | undefined | Promise<Response | undefined>;

function fixture(handler?: Handler) {
  let time = 1_000_000;
  const rows = new Map<string, Row>();
  const states = new Map<string, { owner: string; provider: string; consumed: boolean }>();
  const calls: { url: URL; init?: RequestInit }[] = [];
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", INTEGRATIONS_KEY: "dedicated-test-integration-key-at-least-32-chars", APP_URL: "https://qa.example", ATLASSIAN_CLIENT_ID: "client", ATLASSIAN_CLIENT_SECRET: "private-secret" };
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
    if (sql.startsWith("update qa_integration_connections set config")) {
      const row = rows.get(key);
      if (!row || row.ciphertext !== values[3]) return { rowCount: 0 };
      row.config = JSON.parse(String(values[2]));
      return { rowCount: 1 };
    }
    if (sql.startsWith("update qa_integration_connections set ciphertext")) {
      const row = rows.get(key);
      if (!row || row.ciphertext !== values[2]) return { rowCount: 0 };
      row.ciphertext = String(values[3]);
      return { rowCount: 1 };
    }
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
    const custom = await handler?.(url, init);
    if (custom) return custom;
    if (url.pathname === "/oauth/token") {
      const grant = JSON.parse(String(init?.body));
      const rotated = grant.grant_type === "refresh_token";
      return Response.json({ access_token: rotated ? "new-access" : TOKEN, refresh_token: rotated ? "new-refresh" : REFRESH, expires_in: 3600 });
    }
    if (url.pathname === "/oauth/token/accessible-resources") return Response.json([...sites.map((site) => ({ ...site, scopes })), { id: "confluence", url: sites[0].url, scopes: ["read:confluence-content.all"] }]);
    if (url.pathname.endsWith("/myself")) return Response.json({ accountId: "account-alice", displayName: "Alice", active: true });
    if (url.pathname.endsWith("/project/search")) return Response.json({ values: [{ key: "QA", name: "Quality" }, { key: "NEXT", name: "Next" }], isLast: true });
    if (url.pathname.endsWith("/issuetypes")) return Response.json({ issueTypes: [{ id: "10001", name: "Bug" }, { id: "10002", name: "Sub-task", subtask: true }], total: 2 });
    throw new Error(`Unexpected network request: ${url.href}`);
  }) as typeof fetch;
  const integration = createJiraConnection({ store, fetch: fakeFetch, env, now: () => time });
  async function authorize(owner = "alice") {
    const url = new URL(await integration.beginJiraConnect(owner));
    await integration.finishJiraConnect(owner, "code", url.searchParams.get("state")!);
  }
  return { integration, store, rows, calls, env, authorize, expire: () => { time += 3600_000; } };
}

test("Jira consent binds state to one owner and one exchange, then requires a project selection", async () => {
  const f = fixture();
  const url = new URL(await f.integration.beginJiraConnect("alice"));
  assert.equal(url.origin + url.pathname, "https://auth.atlassian.com/authorize");
  const state = url.searchParams.get("state")!;
  const callback = "https://qa.example/api/integrations/jira/callback";
  assert.equal(url.searchParams.get("redirect_uri"), callback);
  assert.equal(url.searchParams.get("scope"), [...scopes, "offline_access"].join(" "));
  assert.ok(!url.href.includes(f.env.ATLASSIAN_CLIENT_SECRET!));
  await assert.rejects(f.integration.finishJiraConnect("bob", "code", state), /expired/);
  assert.equal(f.calls.length, 0);
  await f.integration.finishJiraConnect("alice", "code", state);
  await assert.rejects(f.integration.finishJiraConnect("alice", "code", state), /already used/);
  assert.equal(f.calls[0].url.href, "https://auth.atlassian.com/oauth/token");
  assert.deepEqual(JSON.parse(String(f.calls[0].init?.body)), { client_id: "client", client_secret: f.env.ATLASSIAN_CLIENT_SECRET, grant_type: "authorization_code", code: "code", redirect_uri: callback });
  assert.equal(f.calls[1].url.href, "https://api.atlassian.com/oauth/token/accessible-resources");
  assert.equal(f.calls[2].url.href, "https://api.atlassian.com/ex/jira/team-id/rest/api/3/myself");
  for (const call of f.calls) {
    assert.equal(call.init?.redirect, "error");
    assert.equal(call.init?.cache, "no-store");
    if (call.url.host === "api.atlassian.com") assert.equal(new Headers(call.init?.headers).get("Authorization"), `Bearer ${TOKEN}`);
  }
  const status = await f.integration.getJiraConnection("alice");
  assert.equal(status.authorized, true);
  assert.equal(status.connected, false);
  assert.deepEqual(status.sites, sites);
  assert.ok(!JSON.stringify([status, f.rows.get("alice:jira")]).includes(TOKEN));
  assert.ok(!JSON.stringify([status, f.rows.get("alice:jira")]).includes(REFRESH));
  await assert.rejects(f.integration.getJiraConfig({ ownerId: "alice" }), /Select a Jira/);
  await assert.rejects(f.integration.validateJiraConnection("bob", details), /Connect your Jira/);
  await assert.rejects(f.integration.validateJiraConnection("alice", { cloudId: "confluence" }), /authorized Jira site/);
  assert.equal(f.calls.length, 3);
});

test("discovery paginates projects and types; invalid settings never overwrite the saved project", async () => {
  const f = fixture((url) => {
    const start = Number(url.searchParams.get("startAt"));
    if (url.pathname.endsWith("/project/search")) return Response.json({ values: [start ? { key: "NEXT", name: "Next" } : { key: "QA", name: "Quality" }], total: 2 });
    if (url.pathname.includes("/QA/")) return Response.json({ issueTypes: [start ? { id: "10002", name: "Task" } : { id: "10001", name: "Bug" }], total: 2 });
    if (url.pathname.includes("/NEXT/")) return Response.json({ issueTypes: [{ id: "10003", name: "Child", subtask: true }], total: 1 });
  });
  await f.authorize();
  const result = await f.integration.validateJiraConnection("alice", { cloudId: details.cloudId });
  assert.deepEqual(result, { projects: [{ key: "QA", name: "Quality", issueTypes: [{ id: "10001", name: "Bug" }, { id: "10002", name: "Task" }] }] });
  assert.equal((await f.integration.getJiraConnection("alice")).connected, false);
  const status = await f.integration.saveJiraConnection("alice", details);
  assert.equal(status.connected, true);
  assert.equal(status.cloudId, details.cloudId);
  assert.equal(status.baseUrl, sites[0].url);
  assert.ok(!JSON.stringify(status).includes(TOKEN));
  for (const input of [{ projectKey: "NEXT" }, { issueType: "10003" }, { autoFile: "true" }, { cloudId: "../admin" }]) {
    await assert.rejects(f.integration.saveJiraConnection("alice", { ...details, ...input }), IntegrationError);
    assert.deepEqual(await f.integration.getJiraConnection("alice"), status);
  }
});

test("queued runs retain project and type only while their owner, site and authorization still match", async () => {
  const f = fixture();
  for (const owner of ["alice", "bob"]) {
    await f.authorize(owner);
    await f.integration.saveJiraConnection(owner, details);
  }
  const { connectionId, baseUrl, cloudId, projectKey, issueType } = await f.integration.getJiraConfig({ ownerId: "alice" });
  const run = { ownerId: "alice", jira: { retestKnown: true, autoFile: true, connectionId, baseUrl, cloudId, projectKey, issueType } };
  await assert.rejects(f.integration.getJiraConfig({ ...run, ownerId: "bob" }), /changed or was disconnected/);
  await assert.rejects(f.integration.getJiraConfig({ ...run, jira: { ...run.jira, cloudId: "other-id" } }), /changed or was disconnected/);
  await f.integration.saveJiraConnection("alice", { ...details, projectKey: "NEXT", autoFile: false });
  assert.equal((await f.integration.getJiraConfig(run)).projectKey, "QA");
  assert.equal((await f.integration.getJiraConfig({ ownerId: "alice" })).projectKey, "NEXT");
  await f.integration.saveJiraConnection("alice", { ...details, cloudId: "other-id" });
  await assert.rejects(f.integration.getJiraConfig(run), /changed or was disconnected/);
  await f.integration.disconnectJira("alice");
  await assert.rejects(f.integration.getJiraConfig(run), /Connect your Jira account/);
  assert.equal((await f.integration.getJiraConnection("bob")).connected, true);
  await f.authorize();
  await f.integration.saveJiraConnection("alice", details);
  await assert.rejects(f.integration.getJiraConfig(run), /changed or was disconnected/);
});

test("expiring access uses the rotated grant on subsequent refreshes", async () => {
  const f = fixture();
  await f.authorize();
  await f.integration.saveJiraConnection("alice", details);
  for (const refresh of [REFRESH, "new-refresh"]) {
    f.expire();
    const [config, concurrent] = await Promise.all([f.integration.getJiraConfig({ ownerId: "alice" }), f.integration.getJiraConfig({ ownerId: "alice" })]);
    assert.equal(config.accessToken, "new-access");
    assert.equal(concurrent.accessToken, "new-access");
    assert.equal(JSON.parse(String(f.calls.at(-1)?.init?.body)).refresh_token, refresh);
    await f.integration.getJiraConfig({ ownerId: "alice" });
    assert.ok(!JSON.stringify(await f.integration.getJiraConnection("alice")).includes("new-refresh"));
  }
  assert.equal(f.calls.filter(({ url }) => url.pathname === "/oauth/token").length, 3);
});

test("disconnect cancels an in-flight authorization, selection or refresh without resurrecting credentials", async () => {
  for (const step of ["callback", "settings", "refresh"]) {
    let disconnect = false;
    const f = fixture(async () => {
      if (disconnect) {
        disconnect = false;
        await f.integration.disconnectJira("alice");
      }
      return undefined;
    });
    if (step !== "callback") await f.authorize();
    if (step === "refresh") {
      await f.integration.saveJiraConnection("alice", details);
      f.expire();
    }
    disconnect = true;
    const operation = step === "callback" ? f.authorize() : step === "settings" ? f.integration.saveJiraConnection("alice", details) : f.integration.getJiraConfig({ ownerId: "alice" });
    await assert.rejects(operation, /disconnected|changed/);
    assert.equal(f.rows.has("alice:jira"), false);
  }
});

test("legacy API tokens and unreadable rows are disabled but removable", async () => {
  for (const unreadable of [false, true]) {
    const f = fixture();
    const state = await f.store.beginState("alice", "jira");
    await f.store.consumeState("alice", "jira", state);
    await f.store.save("alice", "jira", { externalAccountId: "alice", displayName: "Alice", credentials: { baseUrl: sites[0].url, email: "alice@example.com", token: TOKEN }, config: details }, state);
    if (unreadable) f.rows.get("alice:jira")!.ciphertext = "not-decryptable";
    assert.deepEqual(await f.integration.getJiraConnection("alice"), { configured: true, authorized: false, sites: [], connected: false, recoveryRequired: true });
    await assert.rejects(f.integration.getJiraConfig({ ownerId: "alice" }), IntegrationError);
    await assert.rejects(f.integration.saveJiraConnection("alice", details), IntegrationError);
    assert.equal(f.calls.length, 0);
    await f.integration.disconnectJira("alice");
    assert.equal(f.rows.has("alice:jira"), false);
  }
});

test("rejects redirects, provider errors, invalid sites and inactive accounts without exposing credentials", async () => {
  for (const [path, response] of [
    ["/oauth/token", new Response(null, { status: 302, headers: { Location: "http://127.0.0.1" } })],
    ["/oauth/token", Response.json({ error: TOKEN }, { status: 400 })],
    ["/oauth/token", Response.json({ access_token: TOKEN, expires_in: 3600 })],
    ["/accessible-resources", Response.json([{ id: "cloud", url: "https://team.atlassian.net.evil.test", scopes }])],
    ["/accessible-resources", Response.json([{ id: "../other", url: sites[0].url, scopes }])],
    ["/myself", Response.json({ errorMessages: [TOKEN] }, { status: 401 })],
    ["/myself", Response.json({ accountId: "account", active: false })],
  ] as const) {
    const f = fixture((url) => url.pathname.endsWith(path) ? response : undefined);
    await assert.rejects(f.authorize(), (error: unknown) => error instanceof IntegrationError && !error.message.includes(TOKEN));
    assert.equal(f.rows.size, 0);
  }
  const f = fixture((url) => url.pathname.endsWith("/project/search") ? Response.json({ values: [], total: 1 }) : undefined);
  await f.authorize();
  await assert.rejects(f.integration.saveJiraConnection("alice", details), /pagination/);
  assert.equal((await f.integration.getJiraConnection("alice")).connected, false);
});

test("incomplete or insecure OAuth settings disable Jira before contacting Atlassian", async () => {
  for (const override of [{ APP_URL: "http://example.com" }, { ATLASSIAN_CLIENT_SECRET: "" }, { INTEGRATIONS_KEY: "" }]) {
    const f = fixture();
    Object.assign(f.env, override);
    assert.equal((await f.integration.getJiraConnection("alice")).configured, false);
    await assert.rejects(f.authorize(), /not configured/);
    assert.equal(f.calls.length, 0);
  }
});
