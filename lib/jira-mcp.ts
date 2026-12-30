import { createHash } from "node:crypto";
import { IntegrationError, integrationStore } from "./integrations";

const RESOURCE = "https://mcp.atlassian.com/v2/mcp";
const METADATA = "https://mcp.atlassian.com/.well-known/oauth-protected-resource/v2/mcp";
const AUTH = "https://auth.atlassian.com";
const SCOPES = ["read:me", "read:account", "offline_access", "read:jira:agent-interface"];
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const PROVIDER = "jira-mcp";
type Token = { clientId: string; accessToken: string; refreshToken: string; expiresAt: number };
type Dependencies = { store: typeof integrationStore; fetch: typeof fetch; env: NodeJS.ProcessEnv; now: () => number };
type RecordValue = Record<string, unknown>;
function record(value: unknown): RecordValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalidResponse();
  return value as RecordValue;
}
function invalidResponse() { return new IntegrationError("Could not read a valid response from Atlassian Rovo MCP.", 502); }
function reconnect() { return new IntegrationError("Reconnect Atlassian Rovo MCP in Settings to read Jira tickets.", 409); }

// Stop at the matching RPC reply: an SSE connection may stay open after the result.
async function readMessage(response: Response, id?: number): Promise<RecordValue> {
  const reader = response.body?.getReader();
  if (!reader) throw invalidResponse();
  const sse = id !== undefined && response.headers.get("content-type")?.startsWith("text/event-stream");
  const decoder = new TextDecoder();
  let bytes = 0, buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      bytes += value?.byteLength ?? 0;
      if (bytes > 1024 * 1024) throw new IntegrationError("The Jira response was too large.", 413);
      buffer += decoder.decode(value, { stream: !done });
      if (sse) {
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = done ? "" : events.pop()!;
        for (const event of events) {
          const data = event.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
          if (!data) continue;
          const message = record(JSON.parse(data));
          if (message.id === id) return message;
        }
      }
      if (done) {
        if (sse) throw invalidResponse();
        return record(JSON.parse(buffer));
      }
    }
  } catch (error) {
    if (error instanceof IntegrationError) throw error;
    throw invalidResponse();
  } finally { await reader.cancel().catch(() => {}); }
}

function description(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value.trim().slice(0, 8000);
  // ADF: only visible text, never marks, links, attachments or embedded metadata.
  let text = "";
  function visit(node: RecordValue, depth: number) {
    if (depth > 40) throw invalidResponse();
    if (node.type === "text" && typeof node.text === "string") text += node.text.slice(0, 8000 - text.length);
    if (Array.isArray(node.content)) for (const child of node.content) {
      if (text.length >= 8000) return;
      visit(record(child), depth + 1);
    }
    if (node.type === "paragraph" || node.type === "heading" || node.type === "hardBreak") text += "\n";
  }
  const doc = record(value);
  if (doc.type !== "doc" || !Array.isArray(doc.content)) throw invalidResponse();
  visit(doc, 0);
  return text.trim().slice(0, 8000);
}

function parseIssue(result: RecordValue, cloudId: string, key: string) {
  let issue = result.structuredContent;
  if (!issue && Array.isArray(result.content)) {
    const block = result.content.find(item => item?.type === "text");
    try { issue = JSON.parse(block?.text); } catch { throw invalidResponse(); }
  }
  const data = record(issue);
  if (data.key !== key || (data.cloudId !== undefined && data.cloudId !== cloudId)) throw new IntegrationError("Jira returned a different ticket or site.", 409);
  const fields = record(data.fields);
  if (typeof fields.summary !== "string" || !fields.summary.trim()) throw invalidResponse();
  return { key, summary: fields.summary.trim().slice(0, 500), description: description(fields.description) };
}

export function createJiraMcp(overrides: Partial<Dependencies> = {}) {
  const deps: Dependencies = { store: integrationStore, fetch: (...args) => fetch(...args), env: process.env, now: Date.now, ...overrides };
  const refreshes = new Map<string, Promise<string>>();
  function callback() {
    const { APP_URL, INTEGRATIONS_KEY } = deps.env;
    if (!INTEGRATIONS_KEY || INTEGRATIONS_KEY.length < 32) throw new IntegrationError("Set a dedicated INTEGRATIONS_KEY of at least 32 characters.", 503);
    const url = APP_URL && URL.canParse(APP_URL) ? new URL(APP_URL) : null;
    if (!url || url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
        (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) {
      throw new IntegrationError("Set APP_URL to an HTTPS origin (HTTP is allowed only for localhost).", 503);
    }
    return `${url.origin}/api/integrations/jira-mcp/callback`;
  }
  async function request(url: string, init: RequestInit = {}) {
    let response: Response;
    try { response = await deps.fetch(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) }); }
    catch { throw new IntegrationError("Could not reach Atlassian Rovo MCP. Try again.", 502); }
    if (response.ok) return response;
    await response.body?.cancel().catch(() => {});
    if (response.status === 401 || (url === `${AUTH}/oauth/token` && response.status === 400)) throw reconnect();
    if (response.status === 403) throw new IntegrationError("Atlassian denied access. Check your site and Rovo MCP permissions.", 403);
    if (response.status === 429) throw new IntegrationError("Atlassian rate limit reached. Try again later.", 429);
    throw invalidResponse();
  }
  async function begin(ownerId: string) {
    const redirect_uri = callback();
    const resource = await readMessage(await request(METADATA));
    const issuer = Array.isArray(resource.authorization_servers) && resource.authorization_servers[0];
    if (resource.resource !== RESOURCE || typeof issuer !== "string" || !/^https:\/\/auth\.atlassian\.com\/[\w-]+$/.test(issuer)) throw invalidResponse();
    const metadata = await readMessage(await request(`${AUTH}/.well-known/oauth-authorization-server${new URL(issuer).pathname}`));
    const registration = `${issuer}/dcr/register`;
    if (metadata.issuer !== issuer || metadata.registration_endpoint !== registration ||
        metadata.authorization_endpoint !== `${AUTH}/authorize` || metadata.token_endpoint !== `${AUTH}/oauth/token`) throw invalidResponse();
    const client = await readMessage(await request(registration, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "Qascade", redirect_uris: [redirect_uri], grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"], token_endpoint_auth_method: "none", scope: SCOPES.join(" ") }),
    }));
    const clientId = client.client_id;
    if (typeof clientId !== "string" || !clientId || (client.token_endpoint_auth_method !== undefined && client.token_endpoint_auth_method !== "none")) throw invalidResponse();
    const state = await deps.store.beginState(ownerId, PROVIDER, undefined, clientId);
    const verifier = await deps.store.getStateVerifier(ownerId, PROVIDER, state);
    const params = new URLSearchParams({ client_id: clientId, redirect_uri, response_type: "code", scope: SCOPES.join(" "),
      state, resource: RESOURCE, code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") });
    return `${AUTH}/authorize?${params}`;
  }
  async function exchange(clientId: string, grant: Record<string, string>): Promise<Token> {
    const token = await readMessage(await request(`${AUTH}/oauth/token`, {
      method: "POST", body: new URLSearchParams({ ...grant, client_id: clientId, resource: RESOURCE }),
    }));
    const refreshToken = token.refresh_token ?? grant.refresh_token;
    if (typeof token.access_token !== "string" || !token.access_token || typeof refreshToken !== "string" || !refreshToken ||
        typeof token.token_type !== "string" || token.token_type.toLowerCase() !== "bearer" ||
        typeof token.expires_in !== "number" || !Number.isSafeInteger(token.expires_in) || token.expires_in <= 0) throw invalidResponse();
    if (typeof token.scope === "string" && !token.scope.split(/\s+/).includes("read:jira:agent-interface")) throw reconnect();
    return { clientId, accessToken: token.access_token, refreshToken, expiresAt: deps.now() + token.expires_in * 1000 };
  }
  async function finish(ownerId: string, params: URLSearchParams) {
    const state = params.get("state") ?? "";
    const { verifier, clientId } = await deps.store.consumeState(ownerId, PROVIDER, state);
    const code = params.get("code");
    if (!clientId || !code || params.has("error")) throw reconnect();
    const credentials = await exchange(clientId, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: callback() });
    await deps.store.save(ownerId, PROVIDER, { externalAccountId: clientId, displayName: "Atlassian Rovo MCP", credentials, config: {} }, state);
  }
  const load = (ownerId: string) => deps.store.get<Token, unknown>(ownerId, PROVIDER);
  async function status(ownerId: string) {
    try { callback(); } catch (error) {
      if (error instanceof IntegrationError) return { configured: false, connected: false };
      throw error;
    }
    try { return { configured: true, connected: !!await load(ownerId) }; }
    catch (error) {
      if (error instanceof IntegrationError && error.status === 409) return { configured: true, connected: false, recoveryRequired: true };
      throw error;
    }
  }
  async function disconnect(ownerId: string) {
    let stored;
    try { stored = await load(ownerId); }
    catch (error) {
      if (!(error instanceof IntegrationError && error.status === 409)) throw error;
      await deps.store.reset(ownerId, PROVIDER);
      return { disconnected: true, warning: "Local credentials were unreadable. Revoke access in Atlassian settings." };
    }
    await deps.store.remove(ownerId, PROVIDER, stored?.credentials ?? null);
    if (stored) {
      const { clientId, refreshToken } = stored.credentials;
      try {
        const revoked = await request(`${AUTH}/oauth/revoke`, { method: "POST", body: new URLSearchParams({ client_id: clientId, token: refreshToken, token_type_hint: "refresh_token" }) });
        await revoked.body?.cancel();
      } catch { return { disconnected: true, warning: "Disconnected locally. Revoke access in Atlassian settings." }; }
    }
    return { disconnected: true };
  }
  async function refresh(ownerId: string, old: Token) {
    let token: Token;
    try { token = await exchange(old.clientId, { grant_type: "refresh_token", refresh_token: old.refreshToken }); }
    catch (error) {
      const current = (await load(ownerId))?.credentials;
      if (current?.clientId === old.clientId && current.accessToken !== old.accessToken) return current.accessToken;
      throw error;
    }
    if (await deps.store.updateCredentials(ownerId, PROVIDER, old, token)) return token.accessToken;
    const current = (await load(ownerId))?.credentials;
    if (current?.clientId !== old.clientId || current.accessToken === old.accessToken) throw reconnect();
    return current.accessToken;
  }
  async function accessToken(ownerId: string) {
    const stored = await load(ownerId);
    if (!stored) throw reconnect();
    const old = stored.credentials;
    if (old.expiresAt > deps.now() + 60_000) return old.accessToken;
    const pending = refreshes.get(stored.id);
    if (pending) return pending;
    const rotating = refresh(ownerId, old);
    refreshes.set(stored.id, rotating);
    try { return await rotating; } finally { refreshes.delete(stored.id); }
  }
  async function getIssue(ownerId: string, cloudId: string, projectKey: string, issueKey: string) {
    const key = issueKey.trim().toUpperCase();
    if (!/^[a-zA-Z0-9-]{1,100}$/.test(cloudId) || !/^[A-Z][A-Z0-9_]{0,49}-[1-9]\d{0,15}$/.test(key) || !key.startsWith(`${projectKey.toUpperCase()}-`)) {
      throw new IntegrationError("Enter a Jira ticket key from the selected project.");
    }
    const headers = new Headers({ Authorization: `Bearer ${await accessToken(ownerId)}`, Accept: "application/json, text/event-stream", "Content-Type": "application/json" });
    async function post(method: "initialize" | "notifications/initialized" | "tools/call", params?: RecordValue, id?: number) {
      return request(RESOURCE, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
    }
    async function result(response: Response, id: number) {
      const message = await readMessage(response, id);
      if (message.jsonrpc !== "2.0" || message.id !== id || message.error) throw invalidResponse();
      return record(message.result);
    }
    const initialized = await post("initialize", { protocolVersion: VERSIONS[0], capabilities: {}, clientInfo: { name: "Qascade", version: "1.0" } }, 1);
    const { protocolVersion } = await result(initialized, 1);
    if (typeof protocolVersion !== "string" || !VERSIONS.includes(protocolVersion)) throw invalidResponse();
    headers.set("MCP-Protocol-Version", protocolVersion);
    const session = initialized.headers.get("Mcp-Session-Id");
    if (session) headers.set("Mcp-Session-Id", session);
    try {
      const accepted = await post("notifications/initialized");
      await accepted.body?.cancel();
      const reply = await result(await post("tools/call", { name: "getJiraIssue", arguments: { cloudId, issueIdOrKey: key, fields: ["summary", "description"] } }, 2), 2);
      if (reply.isError) throw new IntegrationError("Could not read that Jira ticket. Check the key, site and your access.", 404);
      return parseIssue(reply, cloudId, key);
    } finally {
      if (session) {
        // Session termination is optional; some servers return 405.
        try { await (await request(RESOURCE, { method: "DELETE", headers })).body?.cancel(); } catch { /* Session expires server-side. */ }
      }
    }
  }
  return { begin, finish, status, disconnect, getIssue };
}

export const jiraMcp = createJiraMcp();
