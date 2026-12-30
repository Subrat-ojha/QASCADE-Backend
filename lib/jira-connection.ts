import { integrationStore, IntegrationError } from "./integrations";
import type { Session } from "./types";

type JiraSite = { id: string; url: string };
type JiraCredentials = { kind: "oauth"; accessToken: string; refreshToken: string; expiresAt: number; sites: JiraSite[]; email?: string };
type JiraSettings = { cloudId: string; projectKey: string; issueType: string; autoFile: boolean };
type JiraAccess = { cloudId: string; accessToken: string };
export type JiraProject = { key: string; name: string; issueTypes: { id: string; name: string }[] };
export type JiraConfig = JiraAccess & JiraSettings & { connectionId: string; baseUrl: string; appUrl: string };
export type JiraConnectionStatus = Partial<JiraSettings> & {
  configured: boolean;
  authorized: boolean;
  sites: JiraSite[];
  connected: boolean;
  recoveryRequired?: boolean;
  connectionId?: string;
  displayName?: string;
  baseUrl?: string;
  email?: string;
};

const scopes = ["read:jira-user", "read:jira-work", "write:jira-work"];
const cloudIdPattern = /^[a-zA-Z0-9_-]{1,128}$/;

function appOrigin(value: string | undefined) {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
  return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) ? url.origin : null;
}

export function createJiraConnection(overrides: { store?: typeof integrationStore; fetch?: typeof fetch; env?: NodeJS.ProcessEnv; now?: () => number } = {}) {
  const store = overrides.store ?? integrationStore;
  const request = overrides.fetch ?? fetch;
  const env = overrides.env ?? process.env;
  const now = overrides.now ?? Date.now;
  const configured = () => Boolean(env.ATLASSIAN_CLIENT_ID && env.ATLASSIAN_CLIENT_SECRET && (env.INTEGRATIONS_KEY?.length ?? 0) >= 32 && appOrigin(env.APP_URL));

  function oauthConfig() {
    if (!configured()) throw new IntegrationError("Jira sign-in is not configured on this server.", 503);
    return { clientId: env.ATLASSIAN_CLIENT_ID!, clientSecret: env.ATLASSIAN_CLIENT_SECRET!, redirectUri: `${appOrigin(env.APP_URL)}/api/integrations/jira/callback` };
  }

  async function beginJiraConnect(ownerId: string) {
    const { clientId, redirectUri } = oauthConfig();
    const url = new URL("https://auth.atlassian.com/authorize");
    url.search = new URLSearchParams({ audience: "api.atlassian.com", client_id: clientId, scope: [...scopes, "offline_access"].join(" "), redirect_uri: redirectUri, state: await store.beginState(ownerId, "jira"), response_type: "code", prompt: "consent" }).toString();
    return url.href;
  }

  async function send(url: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await request(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15_000), cache: "no-store" });
    } catch { throw new IntegrationError("Could not reach Atlassian. Check your network access.", 502); }
    if (!response.ok) {
      if (response.status === 401 || (url === "https://auth.atlassian.com/oauth/token" && [400, 403].includes(response.status))) throw new IntegrationError("Atlassian authorization failed. Sign in to Jira again.", 409);
      if (response.status === 403) throw new IntegrationError("Your Jira account does not have permission for this operation.", 403);
      throw new IntegrationError(`Jira could not complete the request (${response.status}).`, 502);
    }
    return response;
  }

  async function exchange(grant: Record<string, string>) {
    const { clientId, clientSecret } = oauthConfig();
    const response = await send("https://auth.atlassian.com/oauth/token", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, ...grant }),
    });
    const data = await response.json().catch(() => null);
    if (typeof data?.access_token !== "string" || !data.access_token || typeof data.refresh_token !== "string" || !data.refresh_token || !Number.isSafeInteger(data.expires_in) || data.expires_in <= 0) {
      throw new IntegrationError("Atlassian did not grant offline access. Sign in to Jira again.", 502);
    }
    return { accessToken: data.access_token as string, refreshToken: data.refresh_token as string, expiresAt: now() + data.expires_in * 1000 };
  }

  async function jiraRequest(access: JiraAccess, pathname: string, init: RequestInit = {}): Promise<Response> {
    if (!cloudIdPattern.test(access.cloudId) || !pathname.startsWith("/rest/api/3/") || /\.\.|%2e|\\/i.test(pathname)) throw new IntegrationError("Invalid Jira API path.");
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${access.accessToken}`);
    headers.set("Accept", "application/json");
    return send(`https://api.atlassian.com/ex/jira/${access.cloudId}${pathname}`, { ...init, headers });
  }

  async function json(access: JiraAccess, pathname: string): Promise<Record<string, unknown>> {
    const response = await jiraRequest(access, pathname);
    const body: unknown = await response.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new IntegrationError("Jira returned an unexpected response.", 502);
    return body as Record<string, unknown>;
  }

  async function accountFor(access: JiraAccess) {
    const account = await json(access, "/rest/api/3/myself");
    if (typeof account.accountId !== "string" || !account.accountId || account.active === false) throw new IntegrationError("Jira did not verify an active account.");
    return { externalAccountId: account.accountId, displayName: typeof account.displayName === "string" ? account.displayName : "Atlassian", email: typeof account.emailAddress === "string" ? account.emailAddress : undefined };
  }

  async function finishJiraConnect(ownerId: string, code: string, state: string) {
    await store.consumeState(ownerId, "jira", state);
    if (!code) throw new IntegrationError("Jira authorization cancelled.");
    const tokens = await exchange({ grant_type: "authorization_code", code, redirect_uri: oauthConfig().redirectUri });
    const response = await send("https://api.atlassian.com/oauth/token/accessible-resources", { headers: { Authorization: `Bearer ${tokens.accessToken}`, Accept: "application/json" } });
    const resources = await response.json().catch(() => null);
    if (!Array.isArray(resources)) throw new IntegrationError("Atlassian returned an invalid site list.", 502);
    const sites: JiraSite[] = [];
    for (const resource of resources) {
      if (!Array.isArray(resource?.scopes) || !scopes.every((scope) => resource.scopes.includes(scope))) continue;
      if (typeof resource.id !== "string" || !cloudIdPattern.test(resource.id) || typeof resource.url !== "string" || !/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net\/?$/i.test(resource.url)) throw new IntegrationError("Atlassian returned an invalid Jira site.", 502);
      sites.push({ id: resource.id, url: new URL(resource.url).origin });
    }
    if (!sites.length) throw new IntegrationError("Grant access to a Jira Cloud site.");
    const { externalAccountId, displayName, email } = await accountFor({ cloudId: sites[0].id, accessToken: tokens.accessToken });
    const credentials: JiraCredentials = { kind: "oauth", ...tokens, sites, ...(email && { email }) };
    await store.save(ownerId, "jira", { externalAccountId, displayName, credentials, config: {} }, state);
  }

  const load = (ownerId: string) => store.get<JiraCredentials, Partial<JiraSettings>>(ownerId, "jira");

  // Open and fixed issue searches can start together. Rotate each refresh token once.
  const refreshing = new Map<string, Promise<void>>();
  async function rotate(ownerId: string, previous: JiraCredentials) {
    const tokens = await exchange({ grant_type: "refresh_token", refresh_token: previous.refreshToken });
    await store.updateCredentials(ownerId, "jira", previous, { ...previous, ...tokens });
  }
  async function authorized(ownerId: string) {
    oauthConfig();
    const saved = await load(ownerId);
    if (saved?.credentials.kind !== "oauth") throw new IntegrationError("Connect your Jira account in Settings before using Jira.", 409);
    if (saved.credentials.expiresAt > now() + 60_000) return saved;
    let pending = refreshing.get(saved.id);
    if (!pending) {
      pending = rotate(ownerId, saved.credentials).finally(() => refreshing.delete(saved.id));
      refreshing.set(saved.id, pending);
    }
    await pending;
    // Another worker may have already rotated this grant. Never adopt a replacement account.
    const current = await load(ownerId);
    if (current?.id === saved.id && current.credentials.kind === "oauth" && current.credentials.expiresAt > now()) return current;
    throw new IntegrationError("The Jira connection changed or was disconnected. Reload its settings.", 409);
  }

  async function pages(access: JiraAccess, pathname: string, field: string): Promise<Record<string, unknown>[]> {
    const entries: Record<string, unknown>[] = [];
    let start = 0;
    for (;;) {
      const page = await json(access, `${pathname}${pathname.includes("?") ? "&" : "?"}startAt=${start}&maxResults=50`);
      const items = page[field];
      if (!Array.isArray(items) || items.some((item) => !item || typeof item !== "object" || Array.isArray(item))) throw new IntegrationError("Jira returned an unexpected project response.", 502);
      entries.push(...items);
      start += items.length;
      if (page.isLast === true || (typeof page.total === "number" && start >= page.total)) return entries;
      if (!items.length || (page.total === undefined && page.isLast === undefined)) throw new IntegrationError("Jira returned incomplete project pagination.", 502);
    }
  }

  async function discover(ownerId: string, cloudId: unknown) {
    const saved = await authorized(ownerId);
    const site = saved.credentials.sites.find((item) => item.id === cloudId);
    if (!site) throw new IntegrationError("Select an authorized Jira site.");
    const access = { cloudId: site.id, accessToken: saved.credentials.accessToken };
    if ((await accountFor(access)).externalAccountId !== saved.externalAccountId) throw new IntegrationError("The Jira account changed. Reconnect Jira.", 409);
    const projects: JiraProject[] = [];
    for (const project of await pages(access, "/rest/api/3/project/search?action=create", "values")) {
      if (typeof project.key !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(project.key) || typeof project.name !== "string") throw new IntegrationError("Jira returned an invalid project.", 502);
      const issueTypes = (await pages(access, `/rest/api/3/issue/createmeta/${encodeURIComponent(project.key)}/issuetypes`, "issueTypes"))
        .filter((type) => type.subtask !== true && typeof type.id === "string" && /^\d+$/.test(type.id) && typeof type.name === "string")
        .map((type) => ({ id: type.id as string, name: type.name as string }));
      if (issueTypes.length) projects.push({ key: project.key, name: project.name, issueTypes });
    }
    return { saved, site, projects };
  }

  async function getJiraConnection(ownerId: string): Promise<JiraConnectionStatus> {
    const status: JiraConnectionStatus = { configured: configured(), authorized: false, connected: false, sites: [] };
    if ((env.INTEGRATIONS_KEY?.length ?? 0) < 32) return status;
    let saved;
    try { saved = await load(ownerId); }
    catch (error) {
      if (error instanceof IntegrationError && error.status === 409) return { ...status, recoveryRequired: true };
      throw error;
    }
    if (!saved) return status;
    if (saved.credentials.kind !== "oauth" || !status.configured) return { ...status, recoveryRequired: true };
    const { sites, email } = saved.credentials;
    const { cloudId, projectKey, issueType, autoFile } = saved.config;
    const site = sites.find((item) => item.id === cloudId);
    return { ...status, authorized: true, connected: Boolean(site && projectKey && issueType), sites, connectionId: saved.id, displayName: saved.displayName, email, baseUrl: site?.url, cloudId, projectKey, issueType, autoFile };
  }

  async function validateJiraConnection(ownerId: string, input: Record<string, unknown>) {
    const { projects } = await discover(ownerId, input.cloudId);
    return { projects };
  }

  async function saveJiraConnection(ownerId: string, input: Record<string, unknown>) {
    if (typeof input.autoFile !== "boolean") throw new IntegrationError("Auto-file must be true or false.");
    const { saved, site, projects } = await discover(ownerId, input.cloudId);
    const project = projects.find((item) => item.key === input.projectKey);
    const issueType = project?.issueTypes.find((type) => type.id === input.issueType);
    if (!project || !issueType) throw new IntegrationError("Select an available Jira project and issue type.");
    await store.updateConfig<JiraSettings>(ownerId, "jira", { cloudId: site.id, projectKey: project.key, issueType: issueType.id, autoFile: input.autoFile }, saved.credentials);
    return getJiraConnection(ownerId);
  }

  async function getJiraConfig(session: Pick<Session, "ownerId" | "jira">): Promise<JiraConfig> {
    if (!session.ownerId) throw new IntegrationError("This run has no Jira account owner.");
    const saved = await authorized(session.ownerId);
    const { cloudId, projectKey, issueType, autoFile } = saved.config;
    const site = saved.credentials.sites.find((item) => item.id === cloudId);
    if (!site || !projectKey || !issueType || typeof autoFile !== "boolean") throw new IntegrationError("Select a Jira site, project and issue type in Settings before using Jira.", 409);
    const snapshot = session.jira;
    if (snapshot && (snapshot.connectionId !== saved.id || snapshot.baseUrl !== site.url || (snapshot.cloudId !== undefined && snapshot.cloudId !== site.id) || !snapshot.projectKey || !snapshot.issueType)) {
      throw new IntegrationError("The Jira connection for this run changed or was disconnected. Start a new Jira-linked run.", 409);
    }
    return { cloudId: site.id, baseUrl: site.url, accessToken: saved.credentials.accessToken, projectKey: snapshot?.projectKey ?? projectKey, issueType: snapshot?.issueType ?? issueType, autoFile, connectionId: saved.id, appUrl: appOrigin(env.APP_URL)! };
  }

  async function disconnectJira(ownerId: string) {
    let credentials: JiraCredentials | null;
    try { credentials = (await load(ownerId))?.credentials ?? null; }
    catch (error) {
      if (!(error instanceof IntegrationError) || error.status !== 409) throw error;
      return store.reset(ownerId, "jira");
    }
    await store.remove(ownerId, "jira", credentials);
  }

  return { beginJiraConnect, finishJiraConnect, getJiraConnection, validateJiraConnection, saveJiraConnection, disconnectJira, getJiraConfig, jiraRequest };
}

export const jiraConnection = createJiraConnection();
