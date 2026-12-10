import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { integrationStore, IntegrationError } from "./integrations";
import type { Session } from "./types";

export type JiraCredentials = { baseUrl: string; email: string; token: string };
export type JiraSettings = { projectKey: string; issueType: string; autoFile: boolean };
export type JiraProject = { key: string; name: string; issueTypes: { id: string; name: string }[] };
export type JiraConfig = JiraCredentials & JiraSettings & { connectionId: string; appUrl: string | null };
export type JiraConnectionStatus = {
  configured: boolean;
  connected: boolean;
  recoveryRequired?: boolean;
  connectionId?: string;
  displayName?: string;
  baseUrl?: string;
  email?: string;
  projectKey?: string;
  issueType?: string;
  autoFile?: boolean;
};

const blocked = new BlockList();
for (const [address, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) blocked.addSubnet(address, prefix, "ipv4");
blocked.addSubnet("2001:db8::", 32, "ipv6");
blocked.addSubnet("2001::", 23, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");
blocked.addSubnet("3fff::", 20, "ipv6");

export function jiraOrigin(value: unknown): string {
  if (typeof value !== "string" || !/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net\/?$/i.test(value.trim())) {
    throw new IntegrationError("Use your Jira Cloud HTTPS site origin, such as https://team.atlassian.net (no path, credentials, or port).");
  }
  return new URL(value.trim()).origin;
}

function appOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}

export function createJiraConnection(overrides: { store?: typeof integrationStore; fetch?: typeof fetch; lookup?: typeof lookup; env?: NodeJS.ProcessEnv } = {}) {
  const store = overrides.store ?? integrationStore;
  const request = overrides.fetch ?? fetch;
  const resolve = overrides.lookup ?? lookup;
  const env = overrides.env ?? process.env;
  const configured = () => Boolean(env.INTEGRATIONS_KEY && env.INTEGRATIONS_KEY.length >= 32);

  async function jiraRequest(credentials: JiraCredentials, pathname: string, init: RequestInit = {}): Promise<Response> {
    const origin = jiraOrigin(credentials.baseUrl);
    if (!pathname.startsWith("/rest/api/3/") || pathname.includes("..") || pathname.includes("\\")) throw new IntegrationError("Invalid Jira API path.");
    let addresses;
    try { addresses = await resolve(new URL(origin).hostname, { all: true, verbatim: true }); }
    catch { throw new IntegrationError("Could not resolve the Jira site.", 502); }
    if (!addresses.length || addresses.some(({ address }) => {
      const family = isIP(address);
      return family === 4 ? blocked.check(address, "ipv4") : family !== 6 || !/^[23]/i.test(address) || blocked.check(address, "ipv6");
    })) throw new IntegrationError("The Jira site resolves to a private or reserved address.");
    let response: Response;
    try {
      response = await request(`${origin}${pathname}`, {
        ...init, headers: { ...init.headers, Authorization: `Basic ${Buffer.from(`${credentials.email}:${credentials.token}`).toString("base64")}`, Accept: "application/json" },
        redirect: "error", signal: AbortSignal.timeout(15_000), cache: "no-store",
      });
    } catch { throw new IntegrationError("Could not reach Jira. Check your site and network access.", 502); }
    if (response.status >= 300 && response.status < 400) throw new IntegrationError("Jira redirects are not allowed.", 502);
    if (!response.ok) {
      if (response.status === 401) throw new IntegrationError("Jira rejected the account email or API token. Update your connection.", 400);
      if (response.status === 403) throw new IntegrationError("Your Jira account does not have permission for this operation.", 403);
      throw new IntegrationError(`Jira could not complete the request (${response.status}).`, 502);
    }
    return response;
  }

  async function json(credentials: JiraCredentials, pathname: string): Promise<Record<string, unknown>> {
    const response = await jiraRequest(credentials, pathname);
    const body: unknown = await response.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new IntegrationError("Jira returned an unexpected response.", 502);
    return body as Record<string, unknown>;
  }

  async function pages(credentials: JiraCredentials, pathname: string, field: string): Promise<Record<string, unknown>[]> {
    const entries: Record<string, unknown>[] = [];
    let start = 0;
    for (;;) {
      const page = await json(credentials, `${pathname}${pathname.includes("?") ? "&" : "?"}startAt=${start}&maxResults=50`);
      const items = page[field];
      if (!Array.isArray(items) || items.some((item) => !item || typeof item !== "object" || Array.isArray(item))) throw new IntegrationError("Jira returned an unexpected project response.", 502);
      entries.push(...items);
      start += items.length;
      if (page.isLast === true || (typeof page.total === "number" && start >= page.total)) return entries;
      if (!items.length || (page.total === undefined && page.isLast === undefined)) throw new IntegrationError("Jira returned incomplete project pagination.", 502);
    }
  }

  async function credentials(ownerId: string, input: Record<string, unknown>, reuse: boolean): Promise<JiraCredentials> {
    const baseUrl = jiraOrigin(input.baseUrl);
    const email = typeof input.email === "string" ? input.email.trim() : "";
    if (!/^[^\s:@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new IntegrationError("Enter the Jira account email.");
    if (input.token !== undefined && typeof input.token !== "string") throw new IntegrationError("Enter a Jira API token.");
    let token = typeof input.token === "string" ? input.token.trim() : "";
    if (!token && reuse) {
      const current = await store.get<JiraCredentials, JiraSettings>(ownerId, "jira");
      if (current?.credentials.baseUrl === baseUrl && current.credentials.email === email) token = current.credentials.token;
    }
    if (!token || token.length > 4096 || /[\r\n]/.test(token)) throw new IntegrationError("Enter a Jira API token. An existing token can only be reused for the same site and email.");
    return { baseUrl, email, token };
  }

  async function discover(credentials: JiraCredentials) {
    const account = await json(credentials, "/rest/api/3/myself");
    if (typeof account.accountId !== "string" || account.active === false) throw new IntegrationError("Jira did not verify an active account.");
    const projects: JiraProject[] = [];
    for (const project of await pages(credentials, "/rest/api/3/project/search?action=create", "values")) {
      if (typeof project.key !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(project.key) || typeof project.name !== "string") throw new IntegrationError("Jira returned an invalid project.", 502);
      const issueTypes = (await pages(credentials, `/rest/api/3/issue/createmeta/${encodeURIComponent(project.key)}/issuetypes`, "issueTypes"))
        .filter((type) => type.subtask !== true && typeof type.id === "string" && /^\d+$/.test(type.id) && typeof type.name === "string")
        .map((type) => ({ id: type.id as string, name: type.name as string }));
      if (issueTypes.length) projects.push({ key: project.key, name: project.name, issueTypes });
    }
    return { account, projects };
  }

  async function getJiraConnection(ownerId: string): Promise<JiraConnectionStatus> {
    if (!configured()) return { configured: false, connected: false };
    let saved;
    try { saved = await store.get<JiraCredentials, JiraSettings>(ownerId, "jira"); }
    catch (error) {
      if (error instanceof IntegrationError && error.status === 409) return { configured: true, connected: false, recoveryRequired: true };
      throw error;
    }
    return saved ? { configured: true, connected: true, connectionId: saved.id, displayName: saved.displayName, baseUrl: saved.credentials.baseUrl, email: saved.credentials.email, ...saved.config } : { configured: true, connected: false };
  }

  async function validateJiraConnection(ownerId: string, input: Record<string, unknown>) {
    const result = await discover(await credentials(ownerId, input, true));
    return { projects: result.projects };
  }

  async function saveJiraConnection(ownerId: string, input: Record<string, unknown>) {
    if (!configured()) throw new IntegrationError("Jira connections are unavailable until the server integration encryption key is configured.", 503);
    if (typeof input.autoFile !== "boolean") throw new IntegrationError("Auto-file must be true or false.");
    const authorizationState = await store.beginState(ownerId, "jira");
    await store.consumeState(ownerId, "jira", authorizationState);
    const secret = await credentials(ownerId, input, true);
    const { account, projects } = await discover(secret);
    const project = projects.find((item) => item.key === input.projectKey);
    if (!project || !project.issueTypes.some((type) => type.id === input.issueType)) throw new IntegrationError("Select an available Jira project and issue type.");
    await store.save(ownerId, "jira", { externalAccountId: String(account.accountId), displayName: typeof account.displayName === "string" ? account.displayName : secret.email, credentials: secret, config: { projectKey: project.key, issueType: input.issueType as string, autoFile: input.autoFile } }, authorizationState);
    return getJiraConnection(ownerId);
  }

  async function getJiraConfig(session: Pick<Session, "ownerId" | "jira">): Promise<JiraConfig> {
    if (!session.ownerId) throw new IntegrationError("This run has no Jira account owner.");
    const saved = await store.get<JiraCredentials, JiraSettings>(session.ownerId, "jira");
    if (!saved) throw new IntegrationError("Connect your Jira account in Settings before using Jira.", 409);
    const snapshot = session.jira;
    if (snapshot && (!snapshot.connectionId || snapshot.connectionId !== saved.id || snapshot.baseUrl !== saved.credentials.baseUrl || !snapshot.projectKey || !snapshot.issueType)) {
      throw new IntegrationError("The Jira connection for this run changed or was disconnected. Start a new Jira-linked run.", 409);
    }
    return { ...saved.credentials, ...saved.config, ...(snapshot && { projectKey: snapshot.projectKey!, issueType: snapshot.issueType! }), connectionId: saved.id, appUrl: appOrigin(env.APP_URL) };
  }

  async function disconnectJira(ownerId: string) {
    let credentials: JiraCredentials | null;
    try { credentials = (await store.get<JiraCredentials, JiraSettings>(ownerId, "jira"))?.credentials ?? null; }
    catch (error) {
      if (!(error instanceof IntegrationError) || error.status !== 409) throw error;
      return store.reset(ownerId, "jira");
    }
    await store.remove(ownerId, "jira", credentials);
  }

  return { getJiraConnection, validateJiraConnection, saveJiraConnection, disconnectJira, getJiraConfig, jiraRequest };
}

export const jiraConnection = createJiraConnection();
