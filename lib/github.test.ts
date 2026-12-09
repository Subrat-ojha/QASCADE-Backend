import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { query } from "./db";
import { createGithubIntegration, GithubError, validateGithubRepository } from "./github";

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
const BASE_TREE = "c".repeat(40);
const HEAD_TREE = "d".repeat(40);
const BLOB = "e".repeat(40);
const TOKEN = "private-token-never-returned-to-browser";
const pull = { number: 7, title: "Change imports", body: "A pull request", changed_files: 2, base: { sha: BASE, repo: { full_name: "team/app" } }, head: { sha: HEAD, repo: { full_name: "contributor/app" } } };

type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>;
function fixture(handler?: Handler) {
  let now = Date.UTC(2026, 11, 1);
  const states = new Map<string, { owner: string; verifier: string; expires: number }>();
  const connections = new Map<string, { github_user_id: string; login: string; ciphertext: string }>();
  const calls: { url: URL; init?: RequestInit }[] = [];
  const env = { NODE_ENV: "test" as const, APP_URL: "https://qa.example", GITHUB_CLIENT_ID: "client-id", GITHUB_CLIENT_SECRET: "client-secret", CREDENTIALS_KEY: "separate-strong-test-encryption-key" };
  const db = (async (sql: string, values: unknown[] = []) => {
    const rows: unknown[] = [];
    if (sql.startsWith("insert into qa_github_oauth_states")) {
      states.set(String(values[0]), { owner: String(values[1]), verifier: String(values[2]), expires: (values[3] as Date).getTime() });
    } else if (sql.includes("returning verifier")) {
      const state = states.get(String(values[0]));
      if (state && state.owner === values[1] && state.expires > now) { rows.push({ verifier: state.verifier }); states.delete(String(values[0])); }
    } else if (sql.startsWith("delete from qa_github_oauth_states")) {
      for (const [hash, state] of states) if (state.owner === values[0] || state.expires <= now) states.delete(hash);
    } else if (sql.startsWith("insert into qa_github_connections")) {
      connections.set(String(values[0]), { github_user_id: String(values[1]), login: String(values[2]), ciphertext: String(values[3]) });
    } else if (sql.startsWith("select ")) {
      const current = connections.get(String(values[0]));
      if (current) rows.push(current);
    } else if (sql.startsWith("update qa_github_connections")) {
      const current = connections.get(String(values[0]));
      if (current && current.ciphertext === values[1]) { current.ciphertext = String(values[2]); rows.push(current); }
    } else if (sql.startsWith("with states as")) {
      for (const [hash, state] of states) if (state.owner === values[0]) states.delete(hash);
      connections.delete(String(values[0]));
    } else throw new Error(`Unexpected test database operation: ${sql}`);
    return { rows, rowCount: rows.length };
  }) as typeof query;
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? new URL(input.url) : new URL(input);
    calls.push({ url, init });
    if (url.href === "https://github.com/login/oauth/access_token") return Response.json({ access_token: TOKEN, token_type: "bearer", scope: "repo" });
    if (url.href === "https://api.github.com/user") return Response.json({ id: 42, login: "octocat" });
    if (handler) return handler(url, init);
    throw new Error(`Unexpected test network request: ${url.href}`);
  }) as typeof fetch;
  const integration = createGithubIntegration({ query: db, fetch: fakeFetch, env, now: () => now });
  async function connect(owner = "alice") {
    const url = new URL(await integration.beginGithubConnect(owner));
    await integration.finishGithubConnect(owner, "authorization-code", url.searchParams.get("state")!);
    return url;
  }
  return { integration, connect, states, connections, calls, env, advance: (ms: number) => { now += ms; } };
}

test("repository and pull validation reject URLs, traversal, encoded paths, and invalid numbers before network access", async () => {
  assert.equal(validateGithubRepository("team/repo.name-1"), "team/repo.name-1");
  for (const input of ["https://github.com/team/app", "//evil.test/app", "team/..", "team/%2e%2e", "team/app?x=1", "team/app#ref", "team/app/extra", "team\\app", "team/app\n", "team/@app"]) assert.throws(() => validateGithubRepository(input), GithubError);
  const f = fixture();
  for (const number of [0, -1, 1.2, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) await assert.rejects(f.integration.getGithubPull("alice", "team/app", number), /positive integer/);
  assert.equal(f.calls.length, 0);
});

test("OAuth uses a fixed callback, S256 PKCE, owner binding, encrypted tokens, and single-use state", async () => {
  const f = fixture();
  const url = new URL(await f.integration.beginGithubConnect("alice"));
  assert.equal(url.origin, "https://github.com");
  assert.equal(url.searchParams.get("redirect_uri"), "https://qa.example/api/integrations/github/callback");
  assert.equal(url.searchParams.get("scope"), "repo");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  const state = url.searchParams.get("state")!;
  const hash = createHash("sha256").update(state).digest("base64url");
  const pending = f.states.get(hash)!;
  assert.notEqual(hash, state);
  assert.equal(url.searchParams.get("code_challenge"), createHash("sha256").update(pending.verifier).digest("base64url"));
  await assert.rejects(f.integration.finishGithubConnect("bob", "code", state), /expired|already used/);
  assert.equal(f.calls.length, 0);
  const attempts = await Promise.allSettled([f.integration.finishGithubConnect("alice", "code", state), f.integration.finishGithubConnect("alice", "code", state)]);
  assert.equal(attempts.filter((item) => item.status === "fulfilled").length, 1);
  const exchange = new URLSearchParams(String(f.calls[0].init?.body));
  assert.equal(exchange.get("code_verifier"), pending.verifier);
  assert.equal(exchange.get("redirect_uri"), "https://qa.example/api/integrations/github/callback");
  assert.ok(!f.connections.get("alice")!.ciphertext.includes(TOKEN));
  assert.deepEqual(await f.integration.getGithubConnection("alice"), { configured: true, connected: true, login: "octocat" });
  assert.deepEqual(await f.integration.getGithubConnection("bob"), { configured: true, connected: false });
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
  const f = fixture(() => rateLimited ? new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0", "retry-after": "12" } }) : new Response(null, { status: 302, headers: { Location: "https://evil.example/steal" } }));
  await f.connect();
  await assert.rejects(f.integration.listGithubRepositories("alice"), /redirected/);
  assert.ok(f.calls.every((call) => call.init?.redirect === "manual"));
  assert.ok(f.calls.every((call) => ["https://github.com", "https://api.github.com"].includes(call.url.origin)));
  rateLimited = true;
  await assert.rejects(f.integration.listGithubRepositories("alice"), (error: unknown) => error instanceof GithubError && error.status === 429 && /12 seconds/.test(error.message) && !error.message.includes(TOKEN));
});

test("repository pagination fails explicitly rather than silently returning an incomplete list", async () => {
  const f = fixture((url) => {
    assert.equal(url.pathname, "/user/repos");
    return Response.json([{ full_name: "team/app", private: true, default_branch: "main" }], { headers: { Link: '<https://evil.example/next>; rel="next"' } });
  });
  await f.connect();
  await assert.rejects(f.integration.listGithubRepositories("alice"), /exceeds 1,000/);
  assert.equal(f.calls.filter((call) => call.url.pathname === "/user/repos").length, 10);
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
