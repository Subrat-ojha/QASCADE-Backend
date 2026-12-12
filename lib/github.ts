import { createHash } from "node:crypto";
import { createIntegrationStore, IntegrationError, integrationStore } from "./integrations";
import type { ChangedFile, GithubConnection, GithubPull, GithubRepository, PullSnapshot, RepositorySource } from "./impact-types";

const API = "https://api.github.com";
const FILE_LIMIT = 128 * 1024;
const SOURCE_LIMIT = 250;
const BYTE_LIMIT = 4 * 1024 * 1024;
const JS_TS = /\.(?:[cm]?[jt]sx?)$/i;
const CONFIG = /(?:^|\/)(?:package\.json|(?:tsconfig|jsconfig)(?:\.[^/]+)?\.json)$/i;
const EXCLUDED = /(?:^|\/)(?:node_modules|vendor|dist|build|coverage|\.next|\.git)(?:\/|$)/;

type Dependencies = { store: typeof integrationStore; fetch: typeof fetch; env: NodeJS.ProcessEnv; now: () => number };
/** `kind: "pat"` marks a user-supplied fine-grained personal access token; absent means a GitHub App user token. */
type Token = { accessToken: string; kind?: "pat"; refreshToken?: string; expiresAt?: number; refreshExpiresAt?: number };
// Fine-grained tokens only: classic tokens (ghp_) cannot be limited to read-only repository access.
const PERSONAL_TOKEN = /^github_pat_[A-Za-z0-9_]{22,251}$/;
type GithubConfig = { repositories: string[] };
type Installation = { id: number; app_slug: string; permissions: Record<string, string>; suspended_at?: string | null };
type ApiPull = { number: number; title: string; body?: string | null; changed_files?: number; head: { sha: string; repo: { full_name: string } | null }; base: { sha: string; repo: { full_name: string } } };
type TreeEntry = { path: string; type: string; mode: string; sha: string; size?: number };

export class GithubError extends IntegrationError {
  constructor(message: string, status = 400, public readonly returnTo = "/change-impact") { super(message, status); this.name = "GithubError"; }
}

/** Accept names, not URLs, refs, encoded paths, or arbitrary API origins. */
export function validateGithubRepository(repository: string): string {
  if (typeof repository !== "string" || repository !== repository.trim() || repository.length > 140 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_.-]{1,100}$/.test(repository) || repository.split("/").some((part) => part === "." || part === "..")) {
    throw new GithubError("Choose a GitHub repository in owner/name format.");
  }
  return repository;
}

function validatePullNumber(value: number) {
  if (!Number.isSafeInteger(value) || value < 1) throw new GithubError("The pull request number must be a positive integer.");
}
function sha(value: string) {
  if (!/^[a-f0-9]{40}$/i.test(value)) throw new GithubError("GitHub returned an invalid commit identifier.", 502);
  return value;
}
function digest(value: string) { return createHash("sha256").update(value).digest("base64url"); }
function safeWebUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url.href;
  } catch { /* An absent or invalid deployment URL is not evidence. */ }
}
async function mapConcurrent<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const output = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(6, items.length) }, async () => {
    while (next < items.length) { const index = next++; output[index] = await fn(items[index]); }
  }));
  return output;
}

/** Dependencies are instance-local so tests never change process-wide fetch or database state. */
export function createGithubIntegration(overrides: Partial<Dependencies> = {}) {
  const deps: Dependencies = { store: integrationStore, fetch: (...args) => fetch(...args), env: process.env, now: Date.now, ...overrides };
  if (!overrides.store && (overrides.env || overrides.now)) deps.store = createIntegrationStore({ env: deps.env, now: deps.now });
  const refreshes = new Map<string, Promise<string>>();
  function settings() {
    const { APP_URL, GITHUB_CLIENT_ID: clientId, GITHUB_CLIENT_SECRET: clientSecret, GITHUB_APP_SLUG: slug, INTEGRATIONS_KEY: key } = deps.env;
    if (!APP_URL || !clientId || !clientSecret || !slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new GithubError("GitHub App connection is not configured on this server.", 503);
    if (!key || key.length < 32) throw new GithubError("Set INTEGRATIONS_KEY to at least 32 characters to securely connect GitHub.", 503);
    let app: URL;
    try { app = new URL(APP_URL); } catch { throw new GithubError("APP_URL must be a valid application origin.", 503); }
    if (!safeWebUrl(APP_URL) || (app.pathname !== "/" && app.pathname !== "") || app.search || app.hash || (app.protocol !== "https:" && !(app.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(app.hostname)))) {
      throw new GithubError("APP_URL must be an HTTPS origin (HTTP is allowed only for localhost).", 503);
    }
    return { clientId, clientSecret, slug, callback: new URL("/api/integrations/github/callback", app).href, installationUrl: `https://github.com/apps/${slug}/installations/new` };
  }
  async function connection(ownerId: string) {
    try {
      const stored = await deps.store.get<Token, GithubConfig>(ownerId, "github");
      if (!stored) throw new GithubError("Connect your GitHub account first.", 409);
      return stored;
    } catch (error) {
      if (error instanceof IntegrationError && !(error instanceof GithubError)) throw new GithubError(error.message, error.status);
      throw error;
    }
  }
  function selected(config: GithubConfig, repository: string) {
    return config.repositories.some((name) => name.toLowerCase() === repository.toLowerCase());
  }
  async function selectedAccess(ownerId: string, repository: string) {
    const stored = await connection(ownerId);
    if (!selected(stored.config, repository)) throw new GithubError("Select this repository in Settings before accessing its pull requests.", 403);
    const token = await loadToken(ownerId);
    // Refresh and selection changes may overlap; do not continue with a removed selection.
    const current = await connection(ownerId);
    if (current.id !== stored.id || !selected(current.config, repository)) throw new GithubError("The GitHub connection or repository selection changed. Try again.", 409);
    return { token, config: current.config };
  }
  async function request<T>(url: URL, init: RequestInit, signal?: AbortSignal, maxBytes = 10 * 1024 * 1024, raw = false): Promise<{ data: T; more: boolean }> {
    // Never follow redirects, including GitHub repository rename redirects, with credentials.
    if (url.origin !== API && url.href !== "https://github.com/login/oauth/access_token") throw new GithubError("Unsupported GitHub API origin.");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    try {
      const response = await deps.fetch(url, { ...init, cache: "no-store", redirect: "manual", signal: combined });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status >= 300 && response.status < 400) throw new GithubError("GitHub redirected this resource. Select its current repository name and reconnect if necessary.", 502);
        if (response.status === 401) throw new GithubError("GitHub authorization expired or was revoked. Reconnect GitHub.", 401);
        if (response.status === 429 || (response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after")))) {
          const retry = response.headers.get("retry-after");
          const reset = Number(response.headers.get("x-ratelimit-reset"));
          const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : reset > 0 ? Math.max(1, Math.ceil(reset - deps.now() / 1000)) : undefined;
          throw new GithubError(`GitHub API rate limit reached.${seconds ? ` Try again in ${seconds} seconds.` : " Try again later."}`, 429);
        }
        if (response.status === 403) throw new GithubError("GitHub denied access. Check the token's or GitHub App's repository access, repository selection, and organization authorization.", 403);
        if (response.status === 404) throw new GithubError("GitHub resource was not found or your account cannot access it.", 404);
        throw new GithubError(`GitHub API request failed (HTTP ${response.status}).`, response.status >= 500 ? 502 : response.status);
      }
      if (response.status === 204) return { data: undefined as T, more: false };
      const reader = response.body?.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      if (reader) {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          length += part.value.byteLength;
          if (length > maxBytes) { await reader.cancel(); throw new GithubError("GitHub response exceeded the evidence size limit.", 413); }
          chunks.push(part.value);
        }
      }
      const bytes = Buffer.concat(chunks, length);
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
      catch { throw new GithubError("GitHub returned content that is not valid UTF-8.", raw ? 413 : 502); }
      return { data: (raw ? text : JSON.parse(text)) as T, more: /rel="next"/.test(response.headers.get("link") || "") };
    } catch (error) {
      if (signal?.aborted) throw error;
      if (controller.signal.aborted) throw new GithubError("GitHub request timed out. Try again.", 504);
      if (error instanceof GithubError) throw error;
      // Do not expose request objects, authorization headers, OAuth codes, or raw provider responses.
      throw new GithubError("Could not read a valid response from GitHub. Try again.", 502);
    } finally { clearTimeout(timeout); }
  }
  function api<T>(token: string, path: string, signal?: AbortSignal, maxBytes?: number, raw = false) {
    return request<T>(new URL(path, API), { headers: { Authorization: `Bearer ${token}`, Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" } }, signal, maxBytes, raw);
  }
  async function exchange(parameters: Record<string, string>): Promise<Token> {
    const config = settings();
    const { data } = await request<{ access_token?: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number; error?: string; token_type?: string; scope?: string }>(new URL("https://github.com/login/oauth/access_token"), {
      method: "POST", headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...parameters }),
    }, undefined, 16 * 1024);
    if (data.error || !data.access_token?.startsWith("ghu_") || data.token_type?.toLowerCase() !== "bearer" || (data.scope !== undefined && data.scope !== "")) {
      throw new GithubError("GitHub App authorization failed. Reconnect using the configured GitHub App.", 401);
    }
    if ((data.expires_in !== undefined && (!Number.isSafeInteger(data.expires_in) || data.expires_in <= 0)) || (data.refresh_token_expires_in !== undefined && (!Number.isSafeInteger(data.refresh_token_expires_in) || data.refresh_token_expires_in <= 0))) throw new GithubError("GitHub returned invalid token expiration details.", 502);
    return { accessToken: data.access_token, ...(data.refresh_token && { refreshToken: data.refresh_token }), ...(data.expires_in && { expiresAt: deps.now() + data.expires_in * 1000 }), ...(data.refresh_token_expires_in && { refreshExpiresAt: deps.now() + data.refresh_token_expires_in * 1000 }) };
  }
  async function refreshToken(ownerId: string): Promise<string> {
    const stored = await connection(ownerId);
    const old = stored.credentials;
    if (!old.expiresAt || old.expiresAt > deps.now() + 60_000) return old.accessToken;
    if (!old.refreshToken || (old.refreshExpiresAt !== undefined && old.refreshExpiresAt <= deps.now())) throw new GithubError("GitHub authorization expired. Reconnect GitHub.", 401);
    let token: Token;
    try { token = await exchange({ grant_type: "refresh_token", refresh_token: old.refreshToken }); }
    catch (error) {
      // Another server may have rotated the one-use refresh token already.
      const current = await connection(ownerId);
      if (current.id === stored.id && current.credentials.accessToken !== old.accessToken) return current.credentials.accessToken;
      throw error;
    }
    const { data: identity } = await api<{ id: number }>(token.accessToken, "/user");
    if (String(identity.id) !== stored.externalAccountId) throw new GithubError("GitHub account verification failed. Reconnect GitHub.", 401);
    if (!await deps.store.updateCredentials(ownerId, "github", old, token)) {
      const current = await connection(ownerId);
      if (current.id !== stored.id || current.credentials.accessToken === old.accessToken) throw new GithubError("The GitHub connection changed during refresh. Reconnect GitHub.", 409);
      return current.credentials.accessToken;
    }
    return token.accessToken;
  }
  async function loadToken(ownerId: string): Promise<string> {
    const pending = refreshes.get(ownerId);
    if (pending) return pending;
    const refresh = refreshToken(ownerId);
    refreshes.set(ownerId, refresh);
    try { return await refresh; }
    catch (error) {
      if (error instanceof IntegrationError && !(error instanceof GithubError)) throw new GithubError(error.message, error.status);
      throw error;
    }
    finally { if (refreshes.get(ownerId) === refresh) refreshes.delete(ownerId); }
  }
  async function getGithubConnection(ownerId: string): Promise<GithubConnection> {
    // Any user can connect with their own token once credentials can be encrypted;
    // the operator-registered GitHub App is an optional second method.
    if ((deps.env.INTEGRATIONS_KEY?.length ?? 0) < 32) return { configured: false, appConfigured: false, connected: false };
    let installationUrl: string | undefined;
    let appConfigured = true;
    try { installationUrl = settings().installationUrl; } catch (error) { if (!(error instanceof GithubError)) throw error; appConfigured = false; }
    let stored;
    try { stored = await deps.store.get<Token, GithubConfig>(ownerId, "github"); }
    catch (error) {
      if (error instanceof IntegrationError && error.status === 409) return { configured: true, appConfigured, connected: false, recoveryRequired: true, ...(installationUrl && { installationUrl }) };
      throw error;
    }
    return { configured: true, appConfigured, connected: !!stored, ...(installationUrl && { installationUrl }), ...(stored && { connectionId: stored.id, login: stored.displayName, repositories: stored.config.repositories, method: stored.credentials.kind === "pat" ? "token" as const : "app" as const }) };
  }
  /** Connect with the user's own fine-grained personal access token (no operator GitHub App needed). */
  async function saveGithubToken(ownerId: string, input: unknown): Promise<GithubConnection> {
    if ((deps.env.INTEGRATIONS_KEY?.length ?? 0) < 32) throw new GithubError("Set INTEGRATIONS_KEY to at least 32 characters to securely connect GitHub.", 503);
    const raw = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>).token : undefined;
    const value = typeof raw === "string" ? raw.trim() : "";
    if (/^gh[opsur]_/.test(value)) throw new GithubError("Use a fine-grained personal access token (it starts with github_pat_). Classic tokens cannot be limited to read-only repository access.");
    if (!PERSONAL_TOKEN.test(value)) throw new GithubError("Enter a GitHub fine-grained personal access token. It starts with github_pat_.");
    // The same one-use attempt as OAuth: a disconnect during validation cancels this save.
    const state = await deps.store.beginState(ownerId, "github", "/settings?tab=integrations");
    await deps.store.consumeState(ownerId, "github", state);
    try {
      const { data: user } = await api<{ id: number; login: string }>(value, "/user");
      if (!Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.login !== "string" || !user.login) throw new GithubError("GitHub did not return a valid account identity.", 502);
      const available = await tokenRepositories(value);
      const previous = await deps.store.get<Token, GithubConfig>(ownerId, "github").catch((error: unknown) => {
        if (error instanceof IntegrationError && error.status === 409) return null;
        throw error;
      });
      const repositories = previous?.externalAccountId === String(user.id) ? available.filter((repo) => selected(previous.config, repo.fullName)).map((repo) => repo.fullName) : [];
      await deps.store.save(ownerId, "github", { externalAccountId: String(user.id), displayName: user.login, credentials: { accessToken: value, kind: "pat" } satisfies Token, config: { repositories } }, state);
    } catch (error) {
      if (error instanceof GithubError && error.status === 401) throw new GithubError("GitHub rejected this token. Check that it is active and not expired.", 400);
      if (error instanceof IntegrationError && !(error instanceof GithubError)) throw new GithubError(error.message, error.status);
      throw error;
    }
    return getGithubConnection(ownerId);
  }
  async function beginGithubConnect(ownerId: string, returnTo = "/change-impact"): Promise<string> {
    const config = settings();
    const destination = returnTo === "settings" || returnTo === "/settings?tab=integrations" ? "/settings?tab=integrations" : "/change-impact";
    const state = await deps.store.beginState(ownerId, "github", destination);
    const verifier = await deps.store.getStateVerifier(ownerId, "github", state);
    const url = new URL("https://github.com/login/oauth/authorize");
    url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.callback, state, code_challenge: digest(verifier), code_challenge_method: "S256" }).toString();
    return url.href;
  }
  async function finishGithubConnect(ownerId: string, code: string, state: string): Promise<string> {
    const config = settings();
    if (!/^[A-Za-z0-9_-]{43}$/.test(state)) throw new GithubError("GitHub connection expired or is invalid. Start again.");
    const pending = await deps.store.consumeState(ownerId, "github", state);
    try {
      if (!code || code.length > 512) throw new GithubError("GitHub authorization was declined or is invalid. Start again.");
      const token = await exchange({ code, redirect_uri: config.callback, code_verifier: pending.verifier });
      const { data: user } = await api<{ id: number; login: string }>(token.accessToken, "/user");
      if (!Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.login !== "string" || !user.login) throw new GithubError("GitHub did not return a valid account identity.", 502);
      const available = await appRepositories(token.accessToken);
      const previous = await deps.store.get<Token, GithubConfig>(ownerId, "github").catch((error: unknown) => {
        // A new authorization replaces unreadable ciphertext, but old selections are dropped.
        if (error instanceof IntegrationError && error.status === 409) return null;
        throw error;
      });
      const repositories = previous?.externalAccountId === String(user.id) ? available.filter((repo) => selected(previous.config, repo.fullName)).map((repo) => repo.fullName) : [];
      await deps.store.save(ownerId, "github", { externalAccountId: String(user.id), displayName: user.login, credentials: token, config: { repositories } }, state);
      return pending.returnTo;
    } catch (error) {
      throw new GithubError(error instanceof IntegrationError ? error.message : "Could not complete the GitHub App connection.", error instanceof IntegrationError ? error.status : 502, pending.returnTo);
    }
  }
  async function disconnectGithub(ownerId: string) {
    // Let an in-flight local refresh finish so revocation uses its current token.
    const pending = refreshes.get(ownerId);
    if (pending) { try { await pending; } catch (error) { if (!(error instanceof IntegrationError)) throw error; } }
    let stored;
    try { stored = await deps.store.get<Token, GithubConfig>(ownerId, "github"); }
    catch (error) {
      if (!(error instanceof IntegrationError) || error.status !== 409) throw error;
      await deps.store.reset(ownerId, "github");
      return { disconnected: true as const, warning: "Unreadable local GitHub credentials were removed. Remote revocation could not be confirmed; check your GitHub authorizations." };
    }
    if (stored?.credentials.kind === "pat") {
      // Personal access tokens can only be revoked by their owner in GitHub settings.
      await deps.store.remove(ownerId, "github", stored.credentials);
      return { disconnected: true as const, warning: "The token was removed from QASCADE. Delete it in GitHub (Settings → Developer settings → Personal access tokens) to revoke it everywhere." };
    }
    if (stored?.credentials.expiresAt && stored.credentials.expiresAt <= deps.now() + 60_000 && stored.credentials.refreshToken) {
      await loadToken(ownerId);
      stored = await deps.store.get<Token, GithubConfig>(ownerId, "github");
    }
    if (stored) {
      let config;
      try { config = settings(); }
      catch (error) {
        if (!(error instanceof GithubError) || error.status !== 503) throw error;
        await deps.store.remove(ownerId, "github", stored.credentials);
        return { disconnected: true as const, warning: "Local GitHub credentials were removed, but provider revocation was not attempted because the GitHub App is no longer configured. Check your GitHub authorizations." };
      }
      try {
        await request<void>(new URL(`/applications/${encodeURIComponent(config.clientId)}/token`, API), {
          method: "DELETE",
          headers: { Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`, Accept: "application/vnd.github+json", "Content-Type": "application/json", "X-GitHub-Api-Version": "2022-11-28" },
          body: JSON.stringify({ access_token: stored.credentials.accessToken }),
        });
      } catch (error) {
        // A 404 means the token is already invalid/revoked. Ambiguous transport or
        // provider failures keep the row so the user can retry remote revocation.
        if (!(error instanceof GithubError) || error.status !== 404) {
          throw new GithubError("GitHub token could not be revoked. The connection was kept; try disconnecting again or revoke it in GitHub Settings.", error instanceof IntegrationError ? error.status : 502);
        }
      }
      const current = await deps.store.get<Token, GithubConfig>(ownerId, "github");
      if (current && (current.id !== stored.id || current.credentials.accessToken !== stored.credentials.accessToken)) throw new GithubError("The GitHub connection changed during revocation. Try disconnecting again.", 409);
    }
    await deps.store.remove(ownerId, "github", stored?.credentials ?? null);
    return { disconnected: true as const };
  }
  async function pages<T>(token: string, path: string, limit: number, signal?: AbortSignal) {
    const items: T[] = [];
    let more = false;
    for (let page = 1; page <= limit; page++) {
      const result = await api<T[]>(token, `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`, signal);
      if (!Array.isArray(result.data)) throw new GithubError("GitHub returned an invalid list response.", 502);
      items.push(...result.data);
      more = result.more;
      if (!more) break;
    }
    return { items, more };
  }
  function pullSummary(pull: ApiPull, repository: string): GithubPull {
    validatePullNumber(pull.number);
    return { number: pull.number, title: pull.title, url: `https://github.com/${repository}/pull/${pull.number}`, headSha: sha(pull.head.sha), baseSha: sha(pull.base.sha) };
  }
  async function appPages<T>(token: string, path: string, key: "installations" | "repositories", signal?: AbortSignal): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; page <= 10; page++) {
      const result = await api<Record<string, unknown>>(token, `${path}?per_page=100&page=${page}`, signal);
      const batch = result.data[key];
      const count = result.data.total_count;
      if (!Array.isArray(batch) || typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 || batch.length > 100) throw new GithubError("GitHub returned an invalid App repository or installation list.", 502);
      if (count > 1_000) throw new GithubError("GitHub App access exceeds 1,000 entries. Select fewer repositories or installations in GitHub.", 413);
      items.push(...batch as T[]);
      if (!result.more && items.length >= count) return items;
      if (!batch.length) throw new GithubError("GitHub returned an incomplete App repository or installation list.", 502);
    }
    throw new GithubError("GitHub App access exceeds 1,000 entries. Select fewer repositories or installations in GitHub.", 413);
  }
  async function appRepositories(token: string, signal?: AbortSignal): Promise<GithubRepository[]> {
    const { slug } = settings();
    const installations = await appPages<Installation>(token, "/user/installations", "installations", signal);
    const repositories = new Map<string, GithubRepository>();
    for (const installation of installations) {
      if (!Number.isSafeInteger(installation.id) || installation.id <= 0 || installation.app_slug !== slug) throw new GithubError("GitHub returned an unexpected App installation.", 502);
      if (installation.suspended_at) continue;
      if (!installation.permissions || Object.values(installation.permissions).some((permission) => permission !== "read") || !["contents", "pull_requests", "deployments"].every((permission) => installation.permissions[permission] === "read")) {
        throw new GithubError("Configure the GitHub App with read-only Contents, Pull requests, and Deployments permissions; write permissions are not allowed.", 503);
      }
      const available = await appPages<{ full_name: string; private: boolean; default_branch: string }>(token, `/user/installations/${installation.id}/repositories`, "repositories", signal);
      for (const repo of available) {
        const fullName = validateGithubRepository(repo.full_name);
        repositories.set(fullName.toLowerCase(), { fullName, private: repo.private, defaultBranch: repo.default_branch });
        if (repositories.size > 1_000) throw new GithubError("GitHub App access exceeds 1,000 repositories. Select fewer repositories in GitHub.", 413);
      }
    }
    return [...repositories.values()].sort((a, b) => a.fullName.localeCompare(b.fullName));
  }
  /** Repositories a fine-grained token can read; the token owner chose them when creating it. */
  async function tokenRepositories(token: string, signal?: AbortSignal): Promise<GithubRepository[]> {
    const result = await pages<{ full_name: string; private: boolean; default_branch: string }>(token, "/user/repos?sort=full_name", 10, signal);
    if (result.more) throw new GithubError("This token can access more than 1,000 repositories. Limit it to the repositories QASCADE should analyze.", 413);
    const repositories = new Map<string, GithubRepository>();
    for (const repo of result.items) {
      const fullName = validateGithubRepository(repo.full_name);
      repositories.set(fullName.toLowerCase(), { fullName, private: repo.private === true, defaultBranch: repo.default_branch });
    }
    return [...repositories.values()].sort((a, b) => a.fullName.localeCompare(b.fullName));
  }
  function availableRepositories(credentials: Token, token: string, signal?: AbortSignal) {
    return credentials.kind === "pat" ? tokenRepositories(token, signal) : appRepositories(token, signal);
  }
  async function listGithubRepositories(ownerId: string, signal?: AbortSignal, all = false): Promise<GithubRepository[]> {
    const token = await loadToken(ownerId);
    const stored = await connection(ownerId);
    const repositories = await availableRepositories(stored.credentials, token, signal);
    return all ? repositories : repositories.filter((repo) => selected(stored.config, repo.fullName));
  }
  async function configureGithubRepositories(ownerId: string, input: unknown): Promise<GithubConnection> {
    if (!Array.isArray(input) || input.length > 1_000 || input.some((repository) => typeof repository !== "string")) throw new GithubError("Choose up to 1,000 GitHub repositories.");
    const requested = new Set(input.map((repository) => validateGithubRepository(repository).toLowerCase()));
    const token = await loadToken(ownerId);
    const stored = await connection(ownerId);
    if (stored.credentials.accessToken !== token) throw new GithubError("The GitHub connection changed. Choose repositories again.", 409);
    const available = await availableRepositories(stored.credentials, token);
    const repositories = available.filter((repo) => requested.has(repo.fullName.toLowerCase())).map((repo) => repo.fullName);
    if (repositories.length !== requested.size) throw new GithubError(`One or more repositories are not accessible through your ${stored.credentials.kind === "pat" ? "access token" : "GitHub App installations"}.`, 403);
    const current = await connection(ownerId);
    if (current.id !== stored.id) throw new GithubError("The GitHub connection changed. Choose repositories again.", 409);
    await deps.store.updateConfig(ownerId, "github", { repositories }, stored.credentials);
    return getGithubConnection(ownerId);
  }
  async function listGithubPulls(ownerId: string, repository: string, signal?: AbortSignal): Promise<GithubPull[]> {
    validateGithubRepository(repository);
    const { token } = await selectedAccess(ownerId, repository);
    const result = await pages<ApiPull>(token, `/repos/${repository}/pulls?state=open&sort=updated&direction=desc`, 5, signal);
    if (result.more) throw new GithubError("This repository has more than 500 open pull requests; the list is incomplete.", 413);
    return result.items.map((pull) => pullSummary(pull, repository));
  }
  async function getGithubPull(ownerId: string, repository: string, pullNumber: number, signal?: AbortSignal): Promise<GithubPull> {
    validateGithubRepository(repository);
    validatePullNumber(pullNumber);
    const { token } = await selectedAccess(ownerId, repository);
    const { data: pull } = await api<ApiPull>(token, `/repos/${repository}/pulls/${pullNumber}`, signal);
    return pullSummary(pull, repository);
  }
  async function fetchPullSnapshot(ownerId: string, repository: string, pullNumber: number, signal?: AbortSignal): Promise<PullSnapshot> {
    validateGithubRepository(repository);
    validatePullNumber(pullNumber);
    const { token, config } = await selectedAccess(ownerId, repository);
    const { data: pull } = await api<ApiPull>(token, `/repos/${repository}/pulls/${pullNumber}`, signal);
    const summary = pullSummary(pull, repository);
    const warnings: string[] = [];
    const changed = await pages<{ filename: string; previous_filename?: string; status: string; patch?: string; additions: number; deletions: number }>(token, `/repos/${repository}/pulls/${pullNumber}/files`, 10, signal);
    if (changed.more || (pull.changed_files !== undefined && pull.changed_files > changed.items.length)) warnings.push(`PR file evidence is incomplete: read ${changed.items.length} of ${pull.changed_files ?? "an unknown number of"} files (application cap 1,000; GitHub cap 3,000).`);
    const files: ChangedFile[] = changed.items.map((file) => ({ path: file.filename, ...(file.previous_filename && { previousPath: file.previous_filename }), status: file.status, ...(file.patch !== undefined && { patch: file.patch }), additions: file.additions, deletions: file.deletions }));
    for (const file of files) {
      if (file.patch === undefined) warnings.push(`Missing patch for ${file.path}; binary, oversized, or unavailable diff evidence.`);
      if (!JS_TS.test(file.path) && !CONFIG.test(file.path)) warnings.push(`Dependency tracing does not support ${file.path}; only JavaScript/TypeScript and alias configuration are read.`);
    }
    const revisions: { revision: "base" | "head"; repository: string; sha: string }[] = [
      { revision: "base", repository: validateGithubRepository(pull.base.repo.full_name), sha: summary.baseSha },
      { revision: "head", repository: pull.head.repo ? validateGithubRepository(pull.head.repo.full_name) : repository, sha: summary.headSha },
    ];
    if (!pull.head.repo) warnings.push("The pull request's fork was deleted; attempting head evidence from the base repository's immutable commit.");
    const changedPaths = new Set(files.flatMap((file) => file.previousPath ? [file.path, file.previousPath] : [file.path]));
    const trees = await mapConcurrent(revisions, async (revision) => {
      if (!selected(config, revision.repository)) {
        warnings.push(`Missing ${revision.revision} source evidence: ${revision.repository} is not selected in Settings.`);
        return { ...revision, candidates: [] as TreeEntry[] };
      }
      try {
        const commit = await api<{ tree: { sha: string } }>(token, `/repos/${revision.repository}/git/commits/${revision.sha}`, signal);
        const tree = await api<{ tree: TreeEntry[]; truncated: boolean }>(token, `/repos/${revision.repository}/git/trees/${sha(commit.data.tree.sha)}?recursive=1`, signal);
        if (tree.data.truncated) warnings.push(`${revision.revision} source tree was truncated by GitHub; dependency evidence is incomplete.`);
        const candidates = tree.data.tree.filter((entry) => entry.type === "blob" && !EXCLUDED.test(entry.path) && (JS_TS.test(entry.path) || CONFIG.test(entry.path)));
        candidates.sort((a, b) => {
          const rank = (path: string) => CONFIG.test(path) ? 0 : changedPaths.has(path) ? 1 : 2;
          return rank(a.path) - rank(b.path) || a.path.localeCompare(b.path);
        });
        return { ...revision, candidates };
      } catch (error) {
        if (!(error instanceof GithubError) || ![404, 409].includes(error.status)) throw error;
        warnings.push(`Missing ${revision.revision} source tree at ${revision.sha}: ${error.message}`);
        return { ...revision, candidates: [] as TreeEntry[] };
      }
    });
    const selectedEntries: { revision: "base" | "head"; repository: string; entry: TreeEntry }[] = [];
    let reserved = 0;
    // Interleave revisions so a large head cannot starve removed/base dependencies.
    const count = Math.max(...trees.map((tree) => tree.candidates.length));
    let capped = false;
    for (let index = 0; index < count; index++) {
      for (const tree of trees) {
        const entry = tree.candidates[index];
        if (!entry) continue;
        if (entry.mode === "120000") { warnings.push(`Skipped symlink source ${tree.revision}:${entry.path}.`); continue; }
        if (entry.size === undefined || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > FILE_LIMIT) { warnings.push(`Missing source ${tree.revision}:${entry.path}: size unknown or exceeds 128 KiB.`); continue; }
        if (selectedEntries.length >= SOURCE_LIMIT || reserved + entry.size > BYTE_LIMIT) { capped = true; continue; }
        reserved += entry.size;
        selectedEntries.push({ revision: tree.revision, repository: tree.repository, entry });
      }
    }
    if (capped) warnings.push("Source evidence is incomplete: the combined base/head budget is 250 source/config files and 4 MiB.");
    const readSources = await mapConcurrent(selectedEntries, async ({ revision, repository: sourceRepo, entry }): Promise<RepositorySource | null> => {
      try {
        const { data: content } = await api<string>(token, `/repos/${sourceRepo}/git/blobs/${sha(entry.sha)}`, signal, FILE_LIMIT, true);
        if (Buffer.byteLength(content, "utf8") !== entry.size || content.includes("\u0000")) {
          warnings.push(`Missing source ${revision}:${entry.path}: binary, invalid UTF-8, or inconsistent blob size.`);
          return null;
        }
        return { path: entry.path, content, revision };
      } catch (error) {
        if (!(error instanceof GithubError) || ![404, 413].includes(error.status)) throw error;
        warnings.push(`Missing source ${revision}:${entry.path}: ${error.message}`);
        return null;
      }
    });
    const sources = readSources.filter((source): source is RepositorySource => source !== null);
    for (const tree of trees) {
      if (!sources.some((source) => source.revision === tree.revision && CONFIG.test(source.path))) warnings.push(`No readable ${tree.revision} package.json/tsconfig/jsconfig alias configuration was found.`);
      for (const file of files) {
        if (tree.revision === "base" && file.status === "added" || tree.revision === "head" && file.status === "removed") continue;
        const path = tree.revision === "base" ? file.previousPath ?? file.path : file.path;
        if (JS_TS.test(path) && !sources.some((source) => source.revision === tree.revision && source.path === path)) warnings.push(`Changed ${tree.revision} source is missing: ${path}.`);
      }
    }
    async function deployment(repositoryName: string, commitSha: string, revision: string): Promise<string | undefined> {
      if (!selected(config, repositoryName)) {
        warnings.push(`${revision} deployment metadata was not read: ${repositoryName} is not selected in Settings.`);
        return;
      }
      try {
        const deployments = await pages<{ id: number; sha: string }>(token, `/repos/${repositoryName}/deployments?sha=${commitSha}`, 2, signal);
        if (deployments.more) warnings.push(`${revision} deployment discovery is incomplete (200 deployment cap).`);
        const exact = deployments.items.filter((item) => item.sha === commitSha);
        if (exact.length > 12) warnings.push(`${revision} deployment status discovery is incomplete (12 deployment cap).`);
        const statuses = await mapConcurrent(exact.slice(0, 12), async (item) => {
          if (!Number.isSafeInteger(item.id) || item.id <= 0) throw new GithubError("GitHub returned an invalid deployment identifier.", 502);
          const result = await api<{ state: string; environment_url?: string }[]>(token, `/repos/${repositoryName}/deployments/${item.id}/statuses?per_page=1`, signal);
          const latest = result.data[0];
          return latest?.state === "success" && latest.environment_url ? safeWebUrl(latest.environment_url) : undefined;
        });
        return statuses.find((url) => !!url);
      } catch (error) {
        if (!(error instanceof GithubError) || error.status !== 404) throw error;
        warnings.push(`${revision} deployment metadata is unavailable (not found or not accessible).`);
      }
    }
    const baseUrl = await deployment(revisions[0].repository, summary.baseSha, "base");
    let headUrl = await deployment(repository, summary.headSha, "head");
    if (!headUrl && revisions[1].repository.toLowerCase() !== repository.toLowerCase()) headUrl = await deployment(revisions[1].repository, summary.headSha, "fork head");
    if (!baseUrl) warnings.push(`No successful deployment environment URL was found for exact base commit ${summary.baseSha}.`);
    if (!headUrl) warnings.push(`No successful deployment environment URL was found for exact head commit ${summary.headSha}.`);
    const { data: current } = await api<ApiPull>(token, `/repos/${repository}/pulls/${pullNumber}`, signal);
    if (current.head.sha !== summary.headSha || current.base.sha !== summary.baseSha) throw new GithubError("The pull request changed while its evidence was being read. Analyze it again.", 409);
    return { ...summary, repository, body: pull.body ?? "", files, sources, warnings: [...new Set(warnings)], ...(headUrl && { headUrl }), ...(baseUrl && { baseUrl }) };
  }
  return { getGithubConnection, beginGithubConnect, finishGithubConnect, saveGithubToken, disconnectGithub, listGithubRepositories, configureGithubRepositories, listGithubPulls, getGithubPull, fetchPullSnapshot };
}

export const { getGithubConnection, beginGithubConnect, finishGithubConnect, saveGithubToken, disconnectGithub, listGithubRepositories, configureGithubRepositories, listGithubPulls, getGithubPull, fetchPullSnapshot } = createGithubIntegration();
