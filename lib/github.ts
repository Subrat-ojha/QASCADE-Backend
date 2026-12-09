import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { query } from "./db";
import type { ChangedFile, GithubConnection, GithubPull, GithubRepository, PullSnapshot, RepositorySource } from "./impact-types";

const API = "https://api.github.com";
const FILE_LIMIT = 128 * 1024;
const SOURCE_LIMIT = 250;
const BYTE_LIMIT = 4 * 1024 * 1024;
const JS_TS = /\.(?:[cm]?[jt]sx?)$/i;
const CONFIG = /(?:^|\/)(?:package\.json|(?:tsconfig|jsconfig)(?:\.[^/]+)?\.json)$/i;
const EXCLUDED = /(?:^|\/)(?:node_modules|vendor|dist|build|coverage|\.next|\.git)(?:\/|$)/;

type Dependencies = { query: typeof query; fetch: typeof fetch; env: NodeJS.ProcessEnv; now: () => number };
type Token = { accessToken: string; refreshToken?: string; expiresAt?: number };
type ApiPull = { number: number; title: string; body?: string | null; changed_files?: number; head: { sha: string; repo: { full_name: string } | null }; base: { sha: string; repo: { full_name: string } } };
type TreeEntry = { path: string; type: string; mode: string; sha: string; size?: number };

export class GithubError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); this.name = "GithubError"; }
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
  const deps: Dependencies = { query, fetch: (...args) => fetch(...args), env: process.env, now: Date.now, ...overrides };
  function encryptionKey() {
    const secret = deps.env.CREDENTIALS_KEY || deps.env.NEON_AUTH_COOKIE_SECRET;
    if (!secret || secret.length < 16) throw new GithubError("Set CREDENTIALS_KEY (or NEON_AUTH_COOKIE_SECRET) to securely connect GitHub.", 503);
    return Buffer.from(hkdfSync("sha256", secret, "qascade", "github-oauth-v1", 32));
  }
  function settings() {
    const { APP_URL, GITHUB_CLIENT_ID: clientId, GITHUB_CLIENT_SECRET: clientSecret } = deps.env;
    if (!APP_URL || !clientId || !clientSecret) throw new GithubError("GitHub connection is not configured on this server.", 503);
    let app: URL;
    try { app = new URL(APP_URL); } catch { throw new GithubError("APP_URL must be a valid application origin.", 503); }
    if (!safeWebUrl(APP_URL) || (app.pathname !== "/" && app.pathname !== "") || app.search || app.hash || (app.protocol !== "https:" && !(app.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(app.hostname)))) {
      throw new GithubError("APP_URL must be an HTTPS origin (HTTP is allowed only for localhost).", 503);
    }
    encryptionKey();
    return { clientId, clientSecret, callback: new URL("/api/integrations/github/callback", app).href };
  }
  function encrypt(ownerId: string, token: Token) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
    cipher.setAAD(Buffer.from(ownerId));
    const bytes = Buffer.concat([cipher.update(JSON.stringify(token), "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), bytes].map((part) => part.toString("base64")).join(".");
  }
  function decrypt(ownerId: string, ciphertext: string): Token {
    const [iv, tag, bytes] = ciphertext.split(".").map((part) => Buffer.from(part, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
    decipher.setAAD(Buffer.from(ownerId));
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(bytes), decipher.final()]).toString("utf8")) as Token;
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
        if (response.status === 403) throw new GithubError("GitHub denied access. Check repository permissions and your organization's OAuth authorization policy.", 403);
        if (response.status === 404) throw new GithubError("GitHub resource was not found or your account cannot access it.", 404);
        throw new GithubError(`GitHub API request failed (HTTP ${response.status}).`, response.status >= 500 ? 502 : response.status);
      }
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
    const { data } = await request<{ access_token?: string; refresh_token?: string; expires_in?: number; error?: string; token_type?: string; scope?: string }>(new URL("https://github.com/login/oauth/access_token"), {
      method: "POST", headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...parameters }),
    }, undefined, 16 * 1024);
    if (data.error || !data.access_token || data.token_type?.toLowerCase() !== "bearer") throw new GithubError("GitHub authorization failed. Start the connection again.");
    if (data.scope !== undefined && !data.scope.split(/[ ,]+/).includes("repo")) throw new GithubError("GitHub repository authorization was not granted. Connect again and allow repository access.");
    return { accessToken: data.access_token, ...(data.refresh_token && { refreshToken: data.refresh_token }), ...(data.expires_in && { expiresAt: deps.now() + data.expires_in * 1000 }) };
  }
  async function loadToken(ownerId: string) {
    const { rows } = await deps.query<{ ciphertext: string; github_user_id: string }>("select ciphertext, github_user_id from qa_github_connections where owner_id = $1", [ownerId]);
    if (!rows[0]) throw new GithubError("Connect your GitHub account first.", 409);
    let token = decrypt(ownerId, rows[0].ciphertext);
    if (token.expiresAt && token.expiresAt <= deps.now() + 60_000) {
      if (!token.refreshToken) throw new GithubError("GitHub authorization expired. Reconnect GitHub.", 401);
      token = await exchange({ grant_type: "refresh_token", refresh_token: token.refreshToken });
      const { data: identity } = await api<{ id: number }>(token.accessToken, "/user");
      if (String(identity.id) !== rows[0].github_user_id) throw new GithubError("GitHub account verification failed. Reconnect GitHub.", 401);
      const result = await deps.query<{ ciphertext: string }>("update qa_github_connections set ciphertext = $3, updated_at = now() where owner_id = $1 and ciphertext = $2 returning ciphertext", [ownerId, rows[0].ciphertext, encrypt(ownerId, token)]);
      if (!result.rows[0]) {
        const current = await deps.query<{ ciphertext: string }>("select ciphertext from qa_github_connections where owner_id = $1", [ownerId]);
        if (!current.rows[0]) throw new GithubError("GitHub was disconnected. Connect again.", 409);
        token = decrypt(ownerId, current.rows[0].ciphertext);
      }
    }
    return token.accessToken;
  }
  async function getGithubConnection(ownerId: string): Promise<GithubConnection> {
    const { rows } = await deps.query<{ login: string }>("select login from qa_github_connections where owner_id = $1", [ownerId]);
    let configured = true;
    try { settings(); } catch (error) { if (!(error instanceof GithubError)) throw error; configured = false; }
    return { configured, connected: !!rows[0], ...(rows[0] && { login: rows[0].login }) };
  }
  async function beginGithubConnect(ownerId: string): Promise<string> {
    const config = settings();
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    await deps.query("delete from qa_github_oauth_states where owner_id = $1 or expires_at <= now()", [ownerId]);
    await deps.query("insert into qa_github_oauth_states (state_hash, owner_id, verifier, expires_at) values ($1, $2, $3, $4)", [digest(state), ownerId, verifier, new Date(deps.now() + 10 * 60_000)]);
    const url = new URL("https://github.com/login/oauth/authorize");
    url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.callback, scope: "repo", state, code_challenge: digest(verifier), code_challenge_method: "S256" }).toString();
    return url.href;
  }
  async function finishGithubConnect(ownerId: string, code: string, state: string): Promise<void> {
    const config = settings();
    if (!/^[A-Za-z0-9_-]{43}$/.test(state) || !code || code.length > 512) throw new GithubError("GitHub connection expired or is invalid. Start again.");
    // DELETE RETURNING atomically enforces owner, TTL, and single use, before any network request.
    const { rows } = await deps.query<{ verifier: string }>("delete from qa_github_oauth_states where state_hash = $1 and owner_id = $2 and expires_at > now() returning verifier", [digest(state), ownerId]);
    if (!rows[0]) throw new GithubError("GitHub connection expired or was already used. Start again.");
    const token = await exchange({ code, redirect_uri: config.callback, code_verifier: rows[0].verifier });
    const { data: user } = await api<{ id: number; login: string }>(token.accessToken, "/user");
    if (!Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.login !== "string" || !user.login) throw new GithubError("GitHub did not return a valid account identity.", 502);
    await deps.query("insert into qa_github_connections (owner_id, github_user_id, login, ciphertext, updated_at) values ($1, $2, $3, $4, now()) on conflict (owner_id) do update set github_user_id = excluded.github_user_id, login = excluded.login, ciphertext = excluded.ciphertext, updated_at = excluded.updated_at", [ownerId, String(user.id), user.login, encrypt(ownerId, token)]);
  }
  async function disconnectGithub(ownerId: string): Promise<void> {
    await deps.query("with states as (delete from qa_github_oauth_states where owner_id = $1) delete from qa_github_connections where owner_id = $1", [ownerId]);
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
  async function listGithubRepositories(ownerId: string, signal?: AbortSignal): Promise<GithubRepository[]> {
    const token = await loadToken(ownerId);
    const result = await pages<{ full_name: string; private: boolean; default_branch: string }>(token, "/user/repos?sort=updated&affiliation=owner,collaborator,organization_member", 10, signal);
    if (result.more) throw new GithubError("GitHub repository list exceeds 1,000 entries. Narrow access using a dedicated GitHub account.", 413);
    return result.items.map((repo) => ({ fullName: validateGithubRepository(repo.full_name), private: repo.private, defaultBranch: repo.default_branch }));
  }
  async function listGithubPulls(ownerId: string, repository: string, signal?: AbortSignal): Promise<GithubPull[]> {
    validateGithubRepository(repository);
    const token = await loadToken(ownerId);
    const result = await pages<ApiPull>(token, `/repos/${repository}/pulls?state=open&sort=updated&direction=desc`, 5, signal);
    if (result.more) throw new GithubError("This repository has more than 500 open pull requests; the list is incomplete.", 413);
    return result.items.map((pull) => pullSummary(pull, repository));
  }
  async function getGithubPull(ownerId: string, repository: string, pullNumber: number, signal?: AbortSignal): Promise<GithubPull> {
    validateGithubRepository(repository);
    validatePullNumber(pullNumber);
    const token = await loadToken(ownerId);
    const { data: pull } = await api<ApiPull>(token, `/repos/${repository}/pulls/${pullNumber}`, signal);
    return pullSummary(pull, repository);
  }
  async function fetchPullSnapshot(ownerId: string, repository: string, pullNumber: number, signal?: AbortSignal): Promise<PullSnapshot> {
    validateGithubRepository(repository);
    validatePullNumber(pullNumber);
    const token = await loadToken(ownerId);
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
    const selected: { revision: "base" | "head"; repository: string; entry: TreeEntry }[] = [];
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
        if (selected.length >= SOURCE_LIMIT || reserved + entry.size > BYTE_LIMIT) { capped = true; continue; }
        reserved += entry.size;
        selected.push({ revision: tree.revision, repository: tree.repository, entry });
      }
    }
    if (capped) warnings.push("Source evidence is incomplete: the combined base/head budget is 250 source/config files and 4 MiB.");
    const readSources = await mapConcurrent(selected, async ({ revision, repository: sourceRepo, entry }): Promise<RepositorySource | null> => {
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
  return { getGithubConnection, beginGithubConnect, finishGithubConnect, disconnectGithub, listGithubRepositories, listGithubPulls, getGithubPull, fetchPullSnapshot };
}

export const { getGithubConnection, beginGithubConnect, finishGithubConnect, disconnectGithub, listGithubRepositories, listGithubPulls, getGithubPull, fetchPullSnapshot } = createGithubIntegration();
