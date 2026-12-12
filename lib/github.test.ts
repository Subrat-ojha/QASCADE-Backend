import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { query } from "./db";
import { createGithubIntegration, GithubError, validateGithubRepository } from "./github";
import { createIntegrationStore, IntegrationError } from "./integrations";

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
const BASE_TREE = "c".repeat(40);
const HEAD_TREE = "d".repeat(40);
const BLOB = "e".repeat(40);
const TOKEN = "ghu_private-token-never-returned-to-browser";
const pull = { number: 7, title: "Change imports", body: "A pull request", changed_files: 2, base: { sha: BASE, repo: { full_name: "team/app" } }, head: { sha: HEAD, repo: { full_name: "contributor/app" } } };

type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>;
function fixture(handler?: Handler) {
  let now = Date.UTC(2026, 11, 1);
  let nextId = 0;
  const states = new Map<string, { owner: string; provider: string; verifier: string; return_to: string; expires: number; consumed: boolean }>();
  type Row = { id: string; owner_id: string; provider: string; external_account_id: string; display_name: string; ciphertext: string; config: { repositories: string[] } };
  const connections = new Map<string, Row>();
  const calls: { url: URL; init?: RequestInit }[] = [];
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", APP_URL: "https://qa.example", GITHUB_CLIENT_ID: "client-id", GITHUB_CLIENT_SECRET: "client-secret", GITHUB_APP_SLUG: "qascade-test", INTEGRATIONS_KEY: "separate-strong-test-integration-key" };
  const provider = {
    token: { access_token: TOKEN, token_type: "bearer", scope: "" } as Record<string, unknown>,
    identity: { id: 42, login: "octocat" },
    installations: [{ id: 123, app_slug: "qascade-test", permissions: { contents: "read", pull_requests: "read", deployments: "read", metadata: "read" } }] as { id: number; app_slug: string; permissions: Record<string, string>; suspended_at?: string }[],
    repositories: [{ full_name: "team/app", private: true, default_branch: "main" }, { full_name: "contributor/app", private: false, default_branch: "main" }],
    installationHandler: undefined as Handler | undefined,
    exchangeHandler: undefined as Handler | undefined,
    revokeHandler: undefined as Handler | undefined,
    identityHandler: undefined as Handler | undefined,
    userRepositories: [{ full_name: "team/app", private: true, default_branch: "main" }],
    userRepositoriesHandler: undefined as Handler | undefined,
  };
  const db = (async (sql: string, values: unknown[] = []) => {
    const rows: unknown[] = [];
    const owner = String(values[0]);
    const current = connections.get(owner);
    if (sql.startsWith("insert into qa_integration_oauth_states")) {
      states.set(String(values[0]), { owner: String(values[1]), provider: String(values[2]), verifier: String(values[3]), return_to: String(values[4]), expires: (values[5] as Date).getTime(), consumed: false });
    } else if ((sql.startsWith("select verifier from qa_integration_oauth_states") || sql.startsWith("update qa_integration_oauth_states")) && sql.includes("state_hash =")) {
      const state = states.get(String(values[0]));
      if (state && !state.consumed && state.owner === values[1] && state.provider === values[2] && state.expires > now) {
        rows.push({ verifier: state.verifier, return_to: state.return_to });
        if (sql.startsWith("update")) state.consumed = true;
      }
    } else if (sql.startsWith("delete from qa_integration_oauth_states")) {
      for (const [hash, state] of states) if ((state.owner === values[0] && state.provider === values[1]) || state.expires <= now) states.delete(hash);
    } else if (sql.startsWith("with attempt as")) {
      const state = states.get(String(values[6]));
      if (state?.consumed && state.owner === values[0] && state.provider === values[1] && state.expires > now) {
        states.delete(String(values[6]));
        const id = current && current.external_account_id === values[2] ? current.id : `connection-${++nextId}`;
        connections.set(owner, { id, owner_id: owner, provider: String(values[1]), external_account_id: String(values[2]), display_name: String(values[3]), ciphertext: String(values[4]), config: JSON.parse(String(values[5])) });
        rows.push({ id });
      }
    } else if (sql.startsWith("insert into qa_integration_connections")) {
      const id = current && current.external_account_id === values[2] ? current.id : `connection-${++nextId}`;
      connections.set(owner, { id, owner_id: owner, provider: String(values[1]), external_account_id: String(values[2]), display_name: String(values[3]), ciphertext: String(values[4]), config: JSON.parse(String(values[5])) });
      rows.push({ id });
    } else if (sql.startsWith("select ")) {
      if (current && current.provider === values[1]) rows.push({ ...current });
    } else if (sql.startsWith("update qa_integration_connections set config")) {
      if (current && current.provider === values[1] && (values[3] === null || current.ciphertext === values[3])) { current.config = JSON.parse(String(values[2])); rows.push(current); }
    } else if (sql.startsWith("update qa_integration_connections set ciphertext")) {
      if (current && current.provider === values[1] && current.ciphertext === values[2]) { current.ciphertext = String(values[3]); rows.push(current); }
    } else if (sql.startsWith("with removed as")) {
      if (current && current.provider === values[1] && current.ciphertext === values[2]) {
        connections.delete(owner);
        for (const [hash, state] of states) if (state.owner === owner && state.provider === values[1]) states.delete(hash);
        rows.push({ owner_id: owner });
      }
    } else if (sql.startsWith("with expected as")) {
      const absent = !connections.has(owner);
      if (absent) for (const [hash, state] of states) if (state.owner === values[0] && state.provider === values[1]) states.delete(hash);
      rows.push({ absent });
    } else if (sql.startsWith("with states as")) {
      for (const [hash, state] of states) if (state.owner === values[0] && state.provider === values[1]) states.delete(hash);
      if (current?.provider === values[1]) connections.delete(owner);
    } else throw new Error(`Unexpected test database operation: ${sql}`);
    return { rows, rowCount: rows.length };
  }) as typeof query;
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? new URL(input.url) : new URL(input);
    calls.push({ url, init });
    if (url.href === "https://github.com/login/oauth/access_token") return provider.exchangeHandler ? provider.exchangeHandler(url, init) : Response.json(provider.token);
    if (url.pathname === "/user") return provider.identityHandler ? provider.identityHandler(url, init) : Response.json(provider.identity);
    if (url.pathname === "/user/repos") return provider.userRepositoriesHandler ? provider.userRepositoriesHandler(url, init) : Response.json(provider.userRepositories);
    if (url.pathname === "/user/installations") return provider.installationHandler ? provider.installationHandler(url, init) : Response.json({ total_count: provider.installations.length, installations: provider.installations });
    if (/^\/user\/installations\/\d+\/repositories$/.test(url.pathname)) return provider.installationHandler ? provider.installationHandler(url, init) : Response.json({ total_count: provider.repositories.length, repositories: provider.repositories });
    if (url.pathname === "/applications/client-id/token") return provider.revokeHandler ? provider.revokeHandler(url, init) : new Response(null, { status: 204 });
    if (handler) return handler(url, init);
    throw new Error(`Unexpected test network request: ${url.href}`);
  }) as typeof fetch;
  const store = createIntegrationStore({ query: db, env, now: () => now });
  const integration = createGithubIntegration({ store, fetch: fakeFetch, env, now: () => now });
  async function connect(owner = "alice", repositories = ["team/app", "contributor/app"]) {
    const url = new URL(await integration.beginGithubConnect(owner));
    await integration.finishGithubConnect(owner, "authorization-code", url.searchParams.get("state")!);
    if (repositories.length) await integration.configureGithubRepositories(owner, repositories);
    return url;
  }
  return { integration, store, connect, states, connections, calls, env, provider, advance: (ms: number) => { now += ms; } };
}

test("repository and pull validation reject URLs, traversal, encoded paths, and invalid numbers before network access", async () => {
  assert.equal(validateGithubRepository("team/repo.name-1"), "team/repo.name-1");
  for (const input of ["https://github.com/team/app", "//evil.test/app", "team/..", "team/%2e%2e", "team/app?x=1", "team/app#ref", "team/app/extra", "team\\app", "team/app\n", "team/@app"]) assert.throws(() => validateGithubRepository(input), GithubError);
  const f = fixture();
  for (const number of [0, -1, 1.2, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) await assert.rejects(f.integration.getGithubPull("alice", "team/app", number), /positive integer/);
  assert.equal(f.calls.length, 0);
});

test("GitHub App OAuth uses fixed callbacks, PKCE, owner binding, encrypted credentials and single-use state without repo scope", async () => {
  const f = fixture();
  const url = new URL(await f.integration.beginGithubConnect("alice", "settings"));
  assert.equal(url.origin, "https://github.com");
  assert.equal(url.searchParams.get("redirect_uri"), "https://qa.example/api/integrations/github/callback");
  assert.equal(url.searchParams.has("scope"), false);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  const state = url.searchParams.get("state")!;
  const hash = createHash("sha256").update(state).digest("base64url");
  const pending = f.states.get(hash)!;
  assert.notEqual(hash, state);
  assert.equal(url.searchParams.get("code_challenge"), createHash("sha256").update(pending.verifier).digest("base64url"));
  await assert.rejects(f.integration.finishGithubConnect("bob", "code", state), /expired|already used/);
  assert.equal(f.calls.length, 0);
  const attempts = await Promise.allSettled([f.integration.finishGithubConnect("alice", "code", state), f.integration.finishGithubConnect("alice", "code", state)]);
  const completed = attempts.filter((item) => item.status === "fulfilled");
  assert.equal(completed.length, 1);
  assert.equal(completed[0].value, "/settings?tab=integrations");
  const exchange = new URLSearchParams(String(f.calls[0].init?.body));
  assert.equal(exchange.get("code_verifier"), pending.verifier);
  assert.equal(exchange.get("redirect_uri"), "https://qa.example/api/integrations/github/callback");
  assert.ok(!f.connections.get("alice")!.ciphertext.includes(TOKEN));
  const status = await f.integration.getGithubConnection("alice");
  assert.deepEqual(status, { configured: true, appConfigured: true, connected: true, connectionId: f.connections.get("alice")!.id, login: "octocat", repositories: [], method: "app", installationUrl: "https://github.com/apps/qascade-test/installations/new" });
  assert.ok(!JSON.stringify(status).includes(TOKEN));
  assert.equal((await f.integration.getGithubConnection("bob")).connected, false);
  await assert.rejects(f.integration.listGithubRepositories("bob"), /Connect your GitHub account/);
  await assert.rejects(f.integration.finishGithubConnect("alice", "code", state), /expired|already used/);
});

test("expired and disconnected states cannot complete; disconnect preserves another user's connection", async () => {
  const f = fixture();
  await f.connect("bob");
  const expired = new URL(await f.integration.beginGithubConnect("alice")).searchParams.get("state")!;
  f.advance(600_001);
  await assert.rejects(f.integration.finishGithubConnect("alice", "code", expired), /expired|already used/);
  await f.connect("alice");
  const pending = new URL(await f.integration.beginGithubConnect("alice")).searchParams.get("state")!;
  await f.integration.disconnectGithub("alice");
  await assert.rejects(f.integration.finishGithubConnect("alice", "code", pending), /expired|already used/);
  await assert.rejects(f.integration.listGithubRepositories("alice"), /Connect your GitHub account/);
  assert.equal((await f.integration.getGithubConnection("bob")).connected, true);
});

test("APP_URL cannot inject callback paths, credentials, or insecure external origins", async () => {
  for (const appUrl of ["https://qa.example/path", "https://qa.example?callback=evil", "https://user:password@qa.example", "http://external.example", "javascript:alert(1)", "https://qa.example/#fragment"]) {
    const f = fixture();
    f.env.APP_URL = appUrl;
    await assert.rejects(f.integration.beginGithubConnect("alice"), /APP_URL/);
    assert.equal(f.states.size, 0);
  }
});

test("API redirects are not followed with authorization and rate limit errors are readable", async () => {
  let rateLimited = false;
  const f = fixture();
  await f.connect();
  f.provider.installationHandler = () => rateLimited ? new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0", "retry-after": "12" } }) : new Response(null, { status: 302, headers: { Location: "https://evil.example/steal" } });
  await assert.rejects(f.integration.listGithubRepositories("alice"), /redirected/);
  assert.ok(f.calls.every((call) => call.init?.redirect === "manual"));
  assert.ok(f.calls.every((call) => ["https://github.com", "https://api.github.com"].includes(call.url.origin)));
  rateLimited = true;
  await assert.rejects(f.integration.listGithubRepositories("alice"), (error: unknown) => error instanceof GithubError && error.status === 429 && /12 seconds/.test(error.message) && !error.message.includes(TOKEN));
});

test("App repository pagination fails explicitly instead of returning a partial list or following untrusted next URLs", async () => {
  const f = fixture();
  await f.connect();
  f.provider.installationHandler = (url) => url.pathname === "/user/installations"
    ? Response.json({ total_count: 1, installations: f.provider.installations })
    : Response.json({ total_count: 1_000, repositories: Array.from({ length: 100 }, (_, index) => ({ full_name: `team/repo-${url.searchParams.get("page")}-${index}`, private: true, default_branch: "main" })) }, { headers: { Link: '<https://evil.example/next>; rel="next"' } });
  const before = f.calls.length;
  await assert.rejects(f.integration.listGithubRepositories("alice", undefined, true), /exceeds 1,000/);
  assert.equal(f.calls.slice(before).filter((call) => call.url.pathname === "/user/installations/123/repositories").length, 10);
  assert.ok(f.calls.every((call) => call.url.origin !== "https://evil.example"));
});

function snapshotHandler(options: { capped?: boolean; drift?: boolean; deploymentFailure?: boolean } = {}): Handler {
  let pullReads = 0;
  return (url) => {
    const path = url.pathname;
    if (path === "/repos/team/app/pulls/7") {
      pullReads++;
      return Response.json(options.drift && pullReads > 1 ? { ...pull, head: { ...pull.head, sha: "f".repeat(40) } } : pull);
    }
    if (path.endsWith("/pulls/7/files")) return Response.json([
      { filename: "src/new.ts", previous_filename: "src/old.ts", status: "renamed", patch: "@@ imports @@", additions: 1, deletions: 1 },
      { filename: "styles.css", status: "modified", additions: 1, deletions: 1 },
    ]);
    if (path === `/repos/team/app/git/commits/${BASE}`) return Response.json({ tree: { sha: BASE_TREE } });
    if (path === `/repos/contributor/app/git/commits/${HEAD}`) return Response.json({ tree: { sha: HEAD_TREE } });
    if (path.includes("/git/trees/")) {
      const base = path.includes(BASE_TREE);
      const paths = options.capped ? Array.from({ length: 130 }, (_, index) => `src/${index}.ts`) : [base ? "src/old.ts" : "src/new.ts", "package.json", "tsconfig.json"];
      return Response.json({ truncated: base, tree: paths.map((file) => ({ path: file, type: "blob", mode: "100644", sha: BLOB, size: 2 })) });
    }
    if (path.endsWith(`/git/blobs/${BLOB}`)) return new Response("{}");
    if (path.endsWith("/deployments")) {
      if (options.deploymentFailure) return new Response(null, { status: 500 });
      const commit = url.searchParams.get("sha");
      if (commit === BASE) return Response.json([{ id: 1, sha: BASE }]);
      if (path.includes("/contributor/")) return Response.json([{ id: 3, sha: HEAD }]);
      // A deployment for the wrong SHA must not be trusted even when the server returns it.
      return Response.json([{ id: 2, sha: BASE }]);
    }
    if (path.endsWith("/deployments/1/statuses")) return Response.json([{ state: "success", environment_url: "https://base.example" }]);
    if (path.endsWith("/deployments/3/statuses")) return Response.json([{ state: "success", environment_url: "https://head.example" }]);
    throw new Error(`Unexpected snapshot request: ${url.href}`);
  };
}

test("snapshot reads immutable base and fork head sources, alias configs, and exact successful deployment URLs", async () => {
  const f = fixture(snapshotHandler());
  await f.connect();
  const snapshot = await f.integration.fetchPullSnapshot("alice", "team/app", 7);
  assert.equal(snapshot.baseUrl, "https://base.example/");
  assert.equal(snapshot.headUrl, "https://head.example/");
  assert.ok(snapshot.sources.some((source) => source.revision === "base" && source.path === "src/old.ts"));
  assert.ok(snapshot.sources.some((source) => source.revision === "head" && source.path === "src/new.ts"));
  assert.equal(snapshot.sources.filter((source) => /(?:package|tsconfig)\.json/.test(source.path)).length, 4);
  assert.ok(snapshot.warnings.some((warning) => /base source tree was truncated/.test(warning)));
  assert.ok(snapshot.warnings.some((warning) => /Missing patch for styles.css/.test(warning)));
  assert.ok(snapshot.warnings.some((warning) => /does not support styles.css/.test(warning)));
  assert.ok(!f.calls.some((call) => call.url.pathname.includes("/deployments/2/statuses")));
});

test("source budget includes both revisions and warns when source evidence is capped", async () => {
  const f = fixture(snapshotHandler({ capped: true }));
  await f.connect();
  const snapshot = await f.integration.fetchPullSnapshot("alice", "team/app", 7);
  assert.equal(snapshot.sources.length, 250);
  assert.equal(snapshot.sources.filter((source) => source.revision === "base").length, 125);
  assert.equal(snapshot.sources.filter((source) => source.revision === "head").length, 125);
  assert.ok(snapshot.warnings.some((warning) => /combined base\/head budget/.test(warning)));
  assert.ok(snapshot.warnings.some((warning) => /Changed base source is missing/.test(warning)));
});

test("SHA drift during evidence reads rejects mixed snapshots", async () => {
  const f = fixture(snapshotHandler({ drift: true }));
  await f.connect();
  await assert.rejects(f.integration.fetchPullSnapshot("alice", "team/app", 7), /changed while its evidence/);
});

test("unexpected deployment failures are errors, not silently missing optional metadata", async () => {
  const f = fixture(snapshotHandler({ deploymentFailure: true }));
  await f.connect();
  await assert.rejects(f.integration.fetchPullSnapshot("alice", "team/app", 7), (error: unknown) => error instanceof GithubError && error.status === 502);
});

test("source byte budget and per-file limits bound network reads with explicit missing-evidence warnings", async () => {
  const normal = snapshotHandler();
  const content = "x".repeat(128 * 1024);
  let blobReads = 0;
  const f = fixture((url, init) => {
    if (url.pathname.includes("/git/trees/")) return Response.json({ truncated: false, tree: [
      ...Array.from({ length: 40 }, (_, index) => ({ path: `src/${index}.ts`, type: "blob", mode: "100644", sha: BLOB, size: content.length })),
      { path: "oversized.ts", type: "blob", mode: "100644", sha: BLOB, size: content.length + 1 },
      { path: "link.ts", type: "blob", mode: "120000", sha: BLOB, size: 20 },
    ] });
    if (url.pathname.includes("/git/blobs/")) { blobReads++; return new Response(content); }
    return normal(url, init);
  });
  await f.connect();
  const snapshot = await f.integration.fetchPullSnapshot("alice", "team/app", 7);
  assert.equal(blobReads, 32);
  assert.equal(snapshot.sources.reduce((bytes, source) => bytes + Buffer.byteLength(source.content), 0), 4 * 1024 * 1024);
  assert.ok(snapshot.warnings.some((warning) => /oversized.ts.*exceeds 128 KiB/.test(warning)));
  assert.ok(snapshot.warnings.some((warning) => /Skipped symlink source/.test(warning)));
  assert.ok(snapshot.warnings.some((warning) => /combined base\/head budget/.test(warning)));
});

test("inactive deployment URLs are not reused; missing optional deployments warn instead of failing", async () => {
  const normal = snapshotHandler();
  const f = fixture((url, init) => {
    if (url.pathname.endsWith("/deployments/1/statuses")) return Response.json([{ state: "inactive", environment_url: "https://destroyed.example" }]);
    if (url.pathname.endsWith("/deployments") && url.searchParams.get("sha") !== BASE) return new Response(null, { status: 404 });
    return normal(url, init);
  });
  await f.connect();
  const snapshot = await f.integration.fetchPullSnapshot("alice", "team/app", 7);
  assert.equal(snapshot.baseUrl, undefined);
  assert.equal(snapshot.headUrl, undefined);
  assert.ok(snapshot.warnings.some((warning) => /deployment metadata is unavailable/.test(warning)));
});

test("repository selection is case-insensitive, owner-isolated and enforced on every pull and snapshot entry point", async () => {
  const f = fixture((url) => url.pathname.endsWith("/pulls") ? Response.json([pull]) : Response.json(pull));
  await f.connect("alice", []);
  await f.connect("bob", ["team/app"]);
  assert.deepEqual(await f.integration.listGithubRepositories("alice"), []);
  assert.deepEqual((await f.integration.listGithubRepositories("alice", undefined, true)).map((repo) => repo.fullName), ["contributor/app", "team/app"]);
  const before = f.calls.length;
  await assert.rejects(f.integration.listGithubPulls("alice", "team/app"), /Select this repository/);
  await assert.rejects(f.integration.getGithubPull("alice", "team/app", 7), /Select this repository/);
  await assert.rejects(f.integration.fetchPullSnapshot("alice", "team/app", 7), /Select this repository/);
  assert.equal(f.calls.length, before);
  await assert.rejects(f.integration.configureGithubRepositories("alice", ["elsewhere/private"]), /not accessible/);
  for (const input of [null, {}, ["https://github.com/team/app"], [7], new Array(1_001).fill("team/app")]) await assert.rejects(f.integration.configureGithubRepositories("alice", input), IntegrationError);
  const status = await f.integration.configureGithubRepositories("alice", ["TEAM/APP", "team/app"]);
  assert.deepEqual(status.repositories, ["team/app"]);
  assert.deepEqual((await f.integration.listGithubRepositories("alice")).map((repo) => repo.fullName), ["team/app"]);
  assert.equal((await f.integration.getGithubPull("alice", "TEAM/APP", 7)).number, 7);
  await f.integration.configureGithubRepositories("alice", []);
  await assert.rejects(f.integration.getGithubPull("alice", "team/app", 7), /Select this repository/);
  assert.equal((await f.integration.listGithubPulls("bob", "team/app")).length, 1);
});

test("snapshot never accesses an unselected fork, including source blobs and fallback deployments", async () => {
  const f = fixture(snapshotHandler());
  await f.connect("alice", ["team/app"]);
  const snapshot = await f.integration.fetchPullSnapshot("alice", "team/app", 7);
  assert.ok(snapshot.sources.every((source) => source.revision === "base"));
  assert.ok(snapshot.warnings.some((warning) => /contributor\/app is not selected/.test(warning)));
  assert.equal(snapshot.headUrl, undefined);
  assert.ok(!f.calls.some((call) => call.url.pathname.startsWith("/repos/contributor/app/")));
});

test("OAuth App tokens, broad scopes, wrong App installations, write permissions and missing evidence permissions are rejected", async () => {
  for (const change of ["oauth-token", "broad-scope", "different-app", "write-permission", "missing-permission"]) {
    const f = fixture();
    if (change === "oauth-token") { f.provider.token.access_token = "gho_oauth-app-token"; f.provider.token.scope = "repo"; }
    if (change === "broad-scope") f.provider.token.scope = "repo";
    if (change === "different-app") f.provider.installations[0].app_slug = "different-app";
    if (change === "write-permission") f.provider.installations[0].permissions.issues = "write";
    if (change === "missing-permission") delete f.provider.installations[0].permissions.contents;
    await assert.rejects(f.connect(), IntegrationError);
    assert.equal(f.connections.size, 0);
  }
  const f = fixture();
  f.provider.installations[0].suspended_at = "2026-12-01T00:00:00Z";
  await f.connect("alice", []);
  assert.deepEqual(await f.integration.listGithubRepositories("alice", undefined, true), []);
});

test("only the dedicated integrations key configures GitHub and allowed return destinations survive declines", async () => {
  const f = fixture();
  f.env.INTEGRATIONS_KEY = "";
  f.env.CREDENTIALS_KEY = "legacy-key-that-must-never-be-used";
  f.env.NEON_AUTH_COOKIE_SECRET = "auth-key-that-must-never-be-used";
  assert.equal((await f.integration.getGithubConnection("alice")).configured, false);
  await assert.rejects(f.integration.beginGithubConnect("alice"), /INTEGRATIONS_KEY/);
  assert.equal(f.calls.length, 0);
  f.env.INTEGRATIONS_KEY = "dedicated-strong-test-integrations-key";
  for (const [input, expected] of [["settings", "/settings?tab=integrations"], ["https://evil.example", "/change-impact"], ["//evil.example", "/change-impact"]]) {
    const url = new URL(await f.integration.beginGithubConnect("alice", input));
    await assert.rejects(f.integration.finishGithubConnect("alice", "", url.searchParams.get("state")!), (error: unknown) => error instanceof GithubError && error.returnTo === expected && /declined/.test(error.message));
  }
});

test("concurrent reads share a refresh, rotate encrypted credentials, and retain repository selections", async () => {
  const f = fixture((url, init) => {
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer ghu_refreshed");
    return Response.json(pull);
  });
  f.provider.token = { access_token: TOKEN, token_type: "bearer", scope: "", expires_in: 120, refresh_token: "ghr_first", refresh_token_expires_in: 3600 };
  await f.connect();
  f.advance(61_000);
  f.provider.exchangeHandler = async (_url, init) => {
    const params = new URLSearchParams(String(init?.body));
    assert.equal(params.get("grant_type"), "refresh_token");
    assert.equal(params.get("refresh_token"), "ghr_first");
    await Promise.resolve();
    return Response.json({ access_token: "ghu_refreshed", token_type: "bearer", scope: "", expires_in: 3600, refresh_token: "ghr_rotated", refresh_token_expires_in: 7200 });
  };
  const before = f.calls.length;
  const results = await Promise.all(Array.from({ length: 6 }, () => f.integration.getGithubPull("alice", "team/app", 7)));
  assert.ok(results.every((result) => result.number === 7));
  assert.equal(f.calls.slice(before).filter((call) => call.url.pathname === "/login/oauth/access_token").length, 1);
  const stored = await f.store.get<{ accessToken: string; refreshToken: string }, { repositories: string[] }>("alice", "github");
  assert.equal(stored!.credentials.refreshToken, "ghr_rotated");
  assert.deepEqual(stored!.config.repositories, ["contributor/app", "team/app"]);
  assert.ok(!f.connections.get("alice")!.ciphertext.includes("ghu_refreshed"));
});

test("refresh cannot resurrect a disconnected connection or overwrite another GitHub identity", async () => {
  for (const changedIdentity of [false, true]) {
    const f = fixture();
    f.provider.token = { access_token: TOKEN, token_type: "bearer", scope: "", expires_in: 120, refresh_token: "ghr_first" };
    await f.connect();
    f.advance(61_000);
    f.provider.exchangeHandler = async () => {
      if (changedIdentity) {
        await f.store.save("alice", "github", { externalAccountId: "99", displayName: "other-user", credentials: { accessToken: "ghu_new-account" }, config: { repositories: [] } });
      } else await f.store.remove("alice", "github");
      return Response.json({ access_token: "ghu_refreshed", token_type: "bearer", scope: "", expires_in: 3600, refresh_token: "ghr_rotated" });
    };
    await assert.rejects(f.integration.getGithubPull("alice", "team/app", 7), /Connect your GitHub account|connection changed/);
    const stored = await f.store.get<{ accessToken: string }, unknown>("alice", "github");
    assert.equal(stored?.credentials.accessToken, changedIdentity ? "ghu_new-account" : undefined);
    assert.ok(!f.calls.some((call) => call.url.pathname.startsWith("/repos/")));
  }
});

test("expired refresh tokens and mismatched refresh identities fail before repository reads", async () => {
  for (const expiredRefresh of [true, false]) {
    const f = fixture();
    f.provider.token = { access_token: TOKEN, token_type: "bearer", scope: "", expires_in: 120, refresh_token: "ghr_first", refresh_token_expires_in: expiredRefresh ? 60 : 3600 };
    await f.connect();
    f.advance(121_000);
    f.provider.identity = { id: 99, login: "other-user" };
    f.provider.token = { access_token: "ghu_refreshed", token_type: "bearer", scope: "", expires_in: 3600 };
    await assert.rejects(f.integration.getGithubPull("alice", "team/app", 7), /expired|verification failed/);
    assert.ok(!f.calls.some((call) => call.url.pathname.startsWith("/repos/")));
  }
});

test("disconnect during OAuth exchange cannot recreate absent or existing GitHub credentials", async () => {
  for (const existing of [false, true]) {
    const f = fixture();
    if (existing) await f.connect("alice", []);
    f.provider.exchangeHandler = async () => {
      await f.integration.disconnectGithub("alice");
      return Response.json(f.provider.token);
    };
    await assert.rejects(f.connect("alice", []), /disconnected|changed/);
    assert.equal(f.connections.has("alice"), false);
  }
});

test("unreadable GitHub credentials can be replaced or reset and missing App configuration allows local removal", async () => {
  const replaced = fixture();
  await replaced.connect("alice", []);
  replaced.env.INTEGRATIONS_KEY = "a-different-strong-integration-key-32-chars";
  assert.equal((await replaced.integration.getGithubConnection("alice")).recoveryRequired, true);
  await replaced.connect("alice", []);
  assert.equal((await replaced.integration.getGithubConnection("alice")).connected, true);
  assert.deepEqual((await replaced.integration.getGithubConnection("alice")).repositories, []);

  const reset = fixture();
  await reset.connect("alice", []);
  reset.connections.get("alice")!.ciphertext = "not-decryptable";
  assert.equal((await reset.integration.getGithubConnection("alice")).recoveryRequired, true);
  const recovered = await reset.integration.disconnectGithub("alice");
  assert.match(recovered.warning!, /Remote revocation could not be confirmed/);
  assert.equal(reset.connections.has("alice"), false);

  const unconfigured = fixture();
  await unconfigured.connect("alice", []);
  delete unconfigured.env.GITHUB_CLIENT_ID;
  // Personal tokens keep GitHub connectable; only the App method becomes unavailable.
  assert.deepEqual(await unconfigured.integration.getGithubConnection("alice"), { configured: true, appConfigured: false, connected: true, connectionId: "connection-1", login: "octocat", repositories: [], method: "app" });
  const before = unconfigured.calls.length;
  const removed = await unconfigured.integration.disconnectGithub("alice");
  assert.match(removed.warning!, /no longer configured/);
  assert.equal(unconfigured.calls.length, before);
  assert.equal(unconfigured.connections.has("alice"), false);
});

test("disconnect revokes only the current token with Basic App credentials before local removal; provider failures keep it retryable", async () => {
  const f = fixture();
  await f.connect("alice");
  await f.connect("bob");
  f.provider.revokeHandler = (url, init) => {
    assert.equal(url.pathname, "/applications/client-id/token");
    assert.equal(init?.method, "DELETE");
    assert.equal(new Headers(init?.headers).get("Authorization"), `Basic ${Buffer.from("client-id:client-secret").toString("base64")}`);
    assert.deepEqual(JSON.parse(String(init?.body)), { access_token: TOKEN });
    assert.ok(f.connections.has("alice"));
    return new Response("provider response with secrets", { status: 500 });
  };
  await assert.rejects(f.integration.disconnectGithub("alice"), (error: unknown) => error instanceof GithubError && error.status === 502 && /kept/.test(error.message) && !error.message.includes("secrets"));
  assert.equal((await f.integration.getGithubConnection("alice")).connected, true);
  f.provider.revokeHandler = () => new Response(null, { status: 204 });
  await f.integration.disconnectGithub("alice");
  assert.equal((await f.integration.getGithubConnection("alice")).connected, false);
  assert.equal((await f.integration.getGithubConnection("bob")).connected, true);
  const before = f.calls.length;
  await f.integration.disconnectGithub("alice");
  assert.equal(f.calls.length, before);
});

test("an already-revoked GitHub token is removed locally without another provider retry", async () => {
  const f = fixture();
  await f.connect("alice", []);
  f.provider.revokeHandler = () => new Response(null, { status: 404 });
  await f.integration.disconnectGithub("alice");
  assert.equal(f.connections.has("alice"), false);
});

test("selection updates cannot resurrect disconnects that occur while GitHub validates repositories", async () => {
  const f = fixture();
  await f.connect();
  f.provider.installationHandler = async (url) => {
    await f.store.remove("alice", "github");
    return url.pathname === "/user/installations"
      ? Response.json({ total_count: 1, installations: f.provider.installations })
      : Response.json({ total_count: f.provider.repositories.length, repositories: f.provider.repositories });
  };
  await assert.rejects(f.integration.configureGithubRepositories("alice", ["team/app"]), /Connect your GitHub account|disconnected/);
  assert.equal(f.connections.has("alice"), false);
});

test("reconnect keeps selections only for the same GitHub identity and drops repositories no longer authorized by the App", async () => {
  const f = fixture();
  await f.connect();
  const oldId = (await f.integration.getGithubConnection("alice")).connectionId;
  f.provider.repositories = [{ full_name: "team/app", private: true, default_branch: "main" }];
  await f.connect("alice", []);
  const sameAccount = await f.integration.getGithubConnection("alice");
  assert.equal(sameAccount.connectionId, oldId);
  assert.deepEqual(sameAccount.repositories, ["team/app"]);
  f.provider.identity = { id: 99, login: "other-user" };
  await f.connect("alice", []);
  const newAccount = await f.integration.getGithubConnection("alice");
  assert.notEqual(newAccount.connectionId, oldId);
  assert.equal(newAccount.login, "other-user");
  assert.deepEqual(newAccount.repositories, []);
});

test("multi-installation repository discovery deduplicates names and rejects known oversized result sets immediately", async () => {
  const f = fixture();
  f.provider.installations.push({ ...f.provider.installations[0], id: 456 });
  await f.connect();
  assert.deepEqual((await f.integration.listGithubRepositories("alice", undefined, true)).map((repo) => repo.fullName), ["contributor/app", "team/app"]);
  f.provider.installationHandler = (url) => url.pathname === "/user/installations"
    ? Response.json({ total_count: 2, installations: f.provider.installations })
    : Response.json({ total_count: 1_001, repositories: [] });
  const before = f.calls.length;
  await assert.rejects(f.integration.listGithubRepositories("alice", undefined, true), /exceeds 1,000/);
  assert.equal(f.calls.length - before, 2);
});

test("disconnect refreshes expiring credentials before revoking the current token", async () => {
  const f = fixture();
  f.provider.token = { access_token: TOKEN, token_type: "bearer", scope: "", expires_in: 120, refresh_token: "ghr_first" };
  await f.connect();
  f.advance(61_000);
  f.provider.token = { access_token: "ghu_refreshed", token_type: "bearer", scope: "", expires_in: 3600, refresh_token: "ghr_rotated" };
  f.provider.revokeHandler = (_url, init) => {
    assert.deepEqual(JSON.parse(String(init?.body)), { access_token: "ghu_refreshed" });
    return new Response(null, { status: 204 });
  };
  await f.integration.disconnectGithub("alice");
  assert.equal((await f.integration.getGithubConnection("alice")).connected, false);
});

test("a concurrent reconnect is preserved when an earlier token revocation finishes", async () => {
  const f = fixture();
  await f.connect();
  f.provider.revokeHandler = async () => {
    await f.store.save("alice", "github", { externalAccountId: "99", displayName: "other-user", credentials: { accessToken: "ghu_new-account" }, config: { repositories: [] } });
    return new Response(null, { status: 204 });
  };
  await assert.rejects(f.integration.disconnectGithub("alice"), /connection changed/);
  const stored = await f.store.get<{ accessToken: string }, unknown>("alice", "github");
  assert.equal(stored!.credentials.accessToken, "ghu_new-account");
});

test("repository selection validation cannot overwrite a reconnect to the same GitHub identity", async () => {
  const f = fixture();
  await f.connect("alice", ["team/app"]);
  let replaced = false;
  f.provider.installationHandler = async (url) => {
    if (!replaced) {
      replaced = true;
      await f.store.save("alice", "github", { externalAccountId: "42", displayName: "octocat", credentials: { accessToken: "ghu_reconnected" }, config: { repositories: [] } });
    }
    return url.pathname === "/user/installations"
      ? Response.json({ total_count: f.provider.installations.length, installations: f.provider.installations })
      : Response.json({ total_count: f.provider.repositories.length, repositories: f.provider.repositories });
  };
  await assert.rejects(f.integration.configureGithubRepositories("alice", ["team/app"]), /integration changed/);
  assert.deepEqual((await f.integration.getGithubConnection("alice")).repositories, []);
});

const PAT = "github_pat_11ABCDEFG0personalTokenNeverReturned_0123456789abcdef";
function withoutApp(env: NodeJS.ProcessEnv) { delete env.GITHUB_CLIENT_ID; delete env.GITHUB_CLIENT_SECRET; delete env.GITHUB_APP_SLUG; }

test("fine-grained personal tokens connect without a GitHub App, stay encrypted, and limit selection to the token's repositories", async () => {
  const f = fixture((url, init) => {
    assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${PAT}`);
    if (url.pathname === "/repos/team/app/pulls") return Response.json([pull]);
    throw new Error(`Unexpected test network request: ${url.href}`);
  });
  withoutApp(f.env);
  assert.deepEqual(await f.integration.getGithubConnection("alice"), { configured: true, appConfigured: false, connected: false });
  const connected = await f.integration.saveGithubToken("alice", { token: `  ${PAT}  ` });
  assert.equal(connected.connected, true);
  assert.equal(connected.method, "token");
  assert.equal(connected.login, "octocat");
  assert.deepEqual(connected.repositories, []);
  assert.ok(!f.connections.get("alice")!.ciphertext.includes(PAT));
  assert.equal(new Headers(f.calls.find((call) => call.url.pathname === "/user")!.init?.headers).get("Authorization"), `Bearer ${PAT}`);
  assert.ok(f.calls.every((call) => !call.url.pathname.startsWith("/user/installations") && call.url.href !== "https://github.com/login/oauth/access_token"));
  assert.deepEqual((await f.integration.listGithubRepositories("alice", undefined, true)).map((repo) => repo.fullName), ["team/app"]);
  await assert.rejects(f.integration.configureGithubRepositories("alice", ["contributor/app"]), (error: unknown) => error instanceof GithubError && error.status === 403 && /access token/.test(error.message));
  await f.integration.configureGithubRepositories("alice", ["team/app"]);
  assert.equal((await f.integration.listGithubPulls("alice", "team/app"))[0].number, 7);
  await assert.rejects(f.integration.listGithubPulls("alice", "contributor/app"), /Select this repository/);
  // Replacing the token for the same GitHub account keeps the existing selection.
  await f.integration.saveGithubToken("alice", { token: `${PAT}x` });
  assert.deepEqual((await f.integration.getGithubConnection("alice")).repositories, ["team/app"]);
  assert.equal((await f.integration.getGithubConnection("bob")).connected, false);
});

test("classic, malformed, rejected and unencryptable personal tokens are refused before anything is saved", async () => {
  const f = fixture();
  for (const input of [{ token: "ghp_classicTokenWithWriteScopes0123456789" }, { token: "gho_oauthToken0123456789012345" }, { token: "not-a-token" }, { token: "" }, { token: 42 }, null, ["github_pat_x"], { token: `${PAT}\nInjected: header` }]) {
    await assert.rejects(f.integration.saveGithubToken("alice", input), GithubError);
  }
  await assert.rejects(f.integration.saveGithubToken("alice", { token: "ghp_classicTokenWithWriteScopes0123456789" }), /fine-grained/);
  assert.equal(f.calls.length, 0);
  f.provider.identityHandler = () => new Response("bad credentials", { status: 401 });
  await assert.rejects(f.integration.saveGithubToken("alice", { token: PAT }), (error: unknown) => error instanceof GithubError && /rejected this token/.test(error.message) && !error.message.includes(PAT));
  f.provider.identityHandler = undefined;
  f.provider.userRepositoriesHandler = () => new Response(JSON.stringify([]), { headers: { link: '<https://api.github.com/user/repos?page=2>; rel="next"' } });
  await assert.rejects(f.integration.saveGithubToken("alice", { token: PAT }), /more than 1,000 repositories/);
  assert.equal(f.connections.size, 0);
  f.env.INTEGRATIONS_KEY = "";
  const before = f.calls.length;
  await assert.rejects(f.integration.saveGithubToken("alice", { token: PAT }), /INTEGRATIONS_KEY/);
  assert.equal(f.calls.length, before);
});

test("disconnecting a personal token removes it locally and never calls the App revocation endpoint", async () => {
  const f = fixture();
  await f.integration.saveGithubToken("alice", { token: PAT });
  await f.connect("bob", []);
  const result = await f.integration.disconnectGithub("alice");
  assert.match(result.warning!, /Delete it in GitHub/);
  assert.equal(f.connections.has("alice"), false);
  assert.equal(f.connections.has("bob"), true);
  assert.ok(f.calls.every((call) => call.url.pathname !== "/applications/client-id/token"));
});

test("a disconnect while a personal token is being validated cannot recreate the connection", async () => {
  const f = fixture();
  f.provider.identityHandler = async () => {
    await f.integration.disconnectGithub("alice");
    return Response.json(f.provider.identity);
  };
  await assert.rejects(f.integration.saveGithubToken("alice", { token: PAT }), /disconnected or changed/);
  assert.equal(f.connections.has("alice"), false);
});
