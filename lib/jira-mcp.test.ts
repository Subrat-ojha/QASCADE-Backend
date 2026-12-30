import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { IntegrationError, integrationStore, type IntegrationProvider } from "./integrations";
import { createJiraMcp } from "./jira-mcp";

const env: NodeJS.ProcessEnv = { NODE_ENV: "test", APP_URL: "https://qa.example", INTEGRATIONS_KEY: "a-dedicated-integration-key-for-testing" };
const resource = "https://mcp.atlassian.com/v2/mcp";
const auth = "https://auth.atlassian.com";
const issuer = `${auth}/example`;
const callback = `${env.APP_URL}/api/integrations/jira-mcp/callback`;
const grant = { access_token: "private", refresh_token: "rotating", expires_in: 3600, token_type: "Bearer" };
const credentials = { clientId: "client", accessToken: "private", refreshToken: "rotating", expiresAt: 3600000 };

test("Rovo public client uses the discovered Atlassian issuer, owner-bound PKCE, minimal scopes and conditional save", async () => {
  let saved: unknown;
  const store = {
    ...integrationStore,
    async beginState(...args) {
      assert.deepEqual(args, ["alice", "jira-mcp", undefined, "client"]);
      return "state";
    },
    async getStateVerifier() { return "verifier"; },
    async consumeState(...args) {
      assert.deepEqual(args, ["alice", "jira-mcp", "state"]);
      return { verifier: "verifier", clientId: "client", returnTo: "/settings?tab=integrations" };
    },
    async save(...args) { saved = args; return "connection"; },
  } satisfies typeof integrationStore;
  const mcp = createJiraMcp({ store, env, now: () => 0, fetch: async (url, init) => {
    assert.equal(init?.redirect, "error");
    switch (String(url)) {
      case "https://mcp.atlassian.com/.well-known/oauth-protected-resource/v2/mcp":
        return Response.json({ resource, authorization_servers: [issuer] });
      case `${auth}/.well-known/oauth-authorization-server/example`:
        return Response.json({ issuer, registration_endpoint: `${issuer}/dcr/register`, authorization_endpoint: `${auth}/authorize`, token_endpoint: `${auth}/oauth/token` });
      case `${issuer}/dcr/register`: {
        const client = JSON.parse(String(init?.body));
        assert.equal(client.token_endpoint_auth_method, "none");
        assert.deepEqual(client.redirect_uris, [callback]);
        return Response.json({ client_id: "client" });
      }
      case `${auth}/oauth/token`:
        assert.deepEqual(Object.fromEntries(new URLSearchParams(String(init?.body))), {
          grant_type: "authorization_code", client_id: "client", code: "code", code_verifier: "verifier", resource, redirect_uri: callback,
        });
        return Response.json(grant);
      default: throw new Error("Unexpected destination");
    }
  } });
  const url = new URL(await mcp.begin("alice"));
  assert.equal(url.origin + url.pathname, `${auth}/authorize`);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    state: "state", client_id: "client", redirect_uri: callback, response_type: "code", resource,
    scope: "read:me read:account offline_access read:jira:agent-interface", code_challenge_method: "S256",
    code_challenge: createHash("sha256").update("verifier").digest("base64url"),
  });
  await mcp.finish("alice", new URLSearchParams("code=code&state=state"));
  assert.deepEqual(saved, ["alice", "jira-mcp", { externalAccountId: "client", displayName: "Atlassian Rovo MCP", credentials, config: {} }, "state"]);
});

test("untrusted discovery cannot redirect registration or disclose provider errors", async () => {
  const calls: string[] = [];
  const mcp = createJiraMcp({ env, fetch: async url => {
    calls.push(String(url));
    return Response.json({ resource, authorization_servers: ["https://auth.atlassian.com.evil.example/secret"] });
  } });
  await assert.rejects(mcp.begin("alice"), (error: Error) => error instanceof IntegrationError && !error.message.includes("secret"));
  assert.deepEqual(calls, ["https://mcp.atlassian.com/.well-known/oauth-protected-resource/v2/mcp"]);
});

function reader(reply: Response, expired = false) {
  const calls: { url: string; method?: string; headers: Headers; body: string }[] = [];
  const stored = { id: "connection", credentials: { ...credentials, expiresAt: expired ? 0 : credentials.expiresAt } };
  const store = {
    ...integrationStore,
    async get<Credentials, Config>(ownerId: string, provider: IntegrationProvider) {
      if (ownerId !== "alice" || provider !== "jira-mcp") return null;
      return { id: stored.id, ownerId, provider, externalAccountId: "client", displayName: "Atlassian Rovo MCP", credentials: stored.credentials as Credentials, config: {} as Config };
    },
    async updateCredentials(...args): Promise<boolean> {
      assert.deepEqual(args, ["alice", "jira-mcp", stored.credentials, { ...credentials, accessToken: "new", refreshToken: "new-refresh" }]);
      return true;
    },
  } satisfies typeof integrationStore;
  const mcp = createJiraMcp({ env, store, now: () => 0, fetch: async (url, init) => {
    calls.push({ url: String(url), method: init?.method, headers: new Headers(init?.headers), body: String(init?.body) });
    if (String(url) === `${auth}/oauth/token`) return Response.json({ ...grant, access_token: "new", refresh_token: "new-refresh" });
    if (init?.method === "DELETE") return new Response(null, { status: 405 });
    const { method } = JSON.parse(String(init?.body));
    if (method === "initialize") return Response.json({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18" } }, { headers: { "Mcp-Session-Id": "session" } });
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    return reply;
  } });
  return { mcp, calls, store };
}

test("refreshes by CAS and reads only the matching SSE response, text and ticket fields", async () => {
  const issue = { key: "QA-12", fields: { summary: "Checkout", description: { type: "doc", content: [
    { type: "paragraph", content: [{ type: "text", text: "First", marks: [{ attrs: { href: "not text" } }] }] },
    { type: "paragraph", content: [{ type: "text", text: "Second" }] },
  ] } } };
  const result = { content: [{ type: "text", text: JSON.stringify(issue) }] };
  const event = JSON.stringify({ jsonrpc: "2.0", id: 2, result });
  let cancelled = false;
  const stream = new ReadableStream({ start(controller) {
    for (const part of ["data:\r\n\r\ndata: {\"id\":9}\r\n\r\ndata: ", event, "\r\n\r", "\n"]) controller.enqueue(new TextEncoder().encode(part));
  }, cancel() { cancelled = true; } });
  const { mcp, calls } = reader(new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8" } }), true);
  assert.deepEqual(await mcp.status("alice"), { configured: true, connected: true });
  assert.deepEqual(await mcp.getIssue("alice", "cloud", "QA", "qa-12"), { key: "QA-12", summary: "Checkout", description: "First\nSecond" });
  assert.equal(cancelled, true);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[0].body)), { client_id: "client", grant_type: "refresh_token", refresh_token: "rotating", resource });
  const rpc = calls.slice(1);
  assert.deepEqual(rpc.map(call => call.method === "POST" ? JSON.parse(call.body).method : call.method), ["initialize", "notifications/initialized", "tools/call", "DELETE"]);
  for (const call of rpc) {
    assert.equal(call.url, resource);
    assert.equal(call.headers.get("Authorization"), "Bearer new");
    if (call !== rpc[0]) {
      assert.equal(call.headers.get("Mcp-Session-Id"), "session");
      assert.equal(call.headers.get("MCP-Protocol-Version"), "2025-06-18");
    }
  }
  assert.deepEqual(JSON.parse(rpc[2].body).params, { name: "getJiraIssue", arguments: { cloudId: "cloud", issueIdOrKey: "QA-12", fields: ["summary", "description"] } });
});

test("JSON structured results are bounded and cannot cross owner, project, ticket or site", async () => {
  const issue = { key: "QA-12", fields: { summary: "x".repeat(600), description: "y".repeat(9000) } };
  const reply = (structuredContent: unknown) => Response.json({ jsonrpc: "2.0", id: 2, result: { structuredContent } });
  const { mcp, calls } = reader(reply(issue));
  await assert.rejects(mcp.getIssue("bob", "cloud", "QA", "QA-12"), IntegrationError);
  await assert.rejects(mcp.getIssue("alice", "cloud", "QA", "QAX-12"), IntegrationError);
  assert.equal(calls.length, 0);
  const ticket = await mcp.getIssue("alice", "cloud", "QA", "QA-12");
  assert.equal(ticket.summary.length, 500);
  assert.equal(ticket.description.length, 8000);
  for (const change of [{ key: "QA-13" }, { cloudId: "other" }]) {
    await assert.rejects(reader(reply({ ...issue, ...change })).mcp.getIssue("alice", "cloud", "QA", "QA-12"), IntegrationError);
  }
});

test("a lost refresh CAS after disconnect never authorizes a tool call", async () => {
  const { mcp, store, calls } = reader(new Response(null), true);
  store.updateCredentials = async () => { store.get = async () => null; return false; };
  await assert.rejects(mcp.getIssue("alice", "cloud", "QA", "QA-12"), IntegrationError);
  assert.deepEqual(calls.map(call => call.url), [`${auth}/oauth/token`]);
});
