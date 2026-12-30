import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { query } from "./db";
import { createIntegrationStore, type IntegrationProvider } from "./integrations";

type Row = { id: string; owner_id: string; provider: string; external_account_id: string; display_name: string; ciphertext: string; config: unknown };
function fixture() {
  let now = Date.now();
  const rows = new Map<string, Row>();
  const states = new Map<string, { owner: string; provider: string; verifier: string; return_to: string; client_id: unknown; expires: number; consumed: boolean }>();
  let beforeUpdate: (() => void) | undefined;
  const db = (async (sql: string, values: unknown[] = []) => {
    const result: unknown[] = [];
    const key = JSON.stringify([values[0], values[1]]);
    const current = rows.get(key);
    let count = 0;
    if (sql.startsWith("with attempt as")) {
      const state = states.get(String(values[6]));
      if (state?.consumed && state.owner === values[0] && state.provider === values[1] && state.expires > now) {
        states.delete(String(values[6]));
        const latest = rows.get(key);
        const row = { id: latest && latest.external_account_id === values[2] ? latest.id : randomUUID(), owner_id: String(values[0]), provider: String(values[1]), external_account_id: String(values[2]), display_name: String(values[3]), ciphertext: String(values[4]), config: JSON.parse(String(values[5])) };
        rows.set(key, row); result.push({ id: row.id }); count = 1;
      }
    } else if (sql.startsWith("insert into qa_integration_connections")) {
      const sameIdentity = current?.external_account_id === values[2];
      const row = { id: sameIdentity ? current!.id : randomUUID(), owner_id: String(values[0]), provider: String(values[1]), external_account_id: String(values[2]), display_name: String(values[3]), ciphertext: String(values[4]), config: JSON.parse(String(values[5])) };
      rows.set(key, row); result.push({ id: row.id }); count = 1;
    } else if (sql.startsWith("select ") && sql.includes("qa_integration_connections")) {
      if (current) { result.push({ ...current }); count = 1; }
    } else if (sql.startsWith("update qa_integration_connections")) {
      beforeUpdate?.(); beforeUpdate = undefined;
      const latest = rows.get(key);
      if (latest && (sql.includes("set config") ? values[3] === null || latest.ciphertext === values[3] : latest.ciphertext === values[2])) {
        if (sql.includes("set config")) latest.config = JSON.parse(String(values[2])); else latest.ciphertext = String(values[3]);
        count = 1;
      }
    } else if (sql.startsWith("with removed as")) {
      beforeUpdate?.(); beforeUpdate = undefined;
      const latest = rows.get(key);
      if (latest?.ciphertext === values[2]) {
        rows.delete(key); result.push({ owner_id: values[0] }); count = 1;
        for (const [hash, state] of states) if (state.owner === values[0] && state.provider === values[1]) states.delete(hash);
      }
    } else if (sql.startsWith("with expected as")) {
      beforeUpdate?.(); beforeUpdate = undefined;
      const absent = !rows.has(key);
      if (absent) for (const [hash, state] of states) if (state.owner === values[0] && state.provider === values[1]) states.delete(hash);
      result.push({ absent }); count = 1;
    } else if (sql.startsWith("with states as")) {
      rows.delete(key);
      for (const [hash, state] of states) if (state.owner === values[0] && state.provider === values[1]) states.delete(hash);
    } else if (sql.startsWith("insert into qa_integration_oauth_states")) {
      states.set(String(values[0]), { owner: String(values[1]), provider: String(values[2]), verifier: String(values[3]), return_to: String(values[4]), client_id: values[6], expires: (values[5] as Date).getTime(), consumed: false }); count = 1;
    } else if (sql.includes("qa_integration_oauth_states") && sql.includes("state_hash =")) {
      const state = states.get(String(values[0]));
      if (state && !state.consumed && state.owner === values[1] && state.provider === values[2] && state.expires > now) {
        result.push({ verifier: state.verifier, return_to: state.return_to, client_id: state.client_id }); count = 1;
        if (sql.startsWith("update qa_integration_oauth_states")) state.consumed = true;
      }
    } else if (sql.startsWith("delete from qa_integration_oauth_states")) {
      for (const [hash, state] of states) if ((state.owner === values[0] && state.provider === values[1]) || state.expires <= now) states.delete(hash);
    } else throw new Error(`Unhandled SQL: ${sql}`);
    return { rows: result, rowCount: count };
  }) as typeof query;
  const env = { NODE_ENV: "test" as const, INTEGRATIONS_KEY: "dedicated-integration-test-encryption-key" };
  const store = createIntegrationStore({ query: db, env, now: () => now });
  return { store, rows, states, env, advance: (ms: number) => { now += ms; }, race: (action: () => void) => { beforeUpdate = action; } };
}
const value = { externalAccountId: "account-1", displayName: "Personal account", credentials: { token: "secret-provider-token" }, config: { project: "QA" } };

test("secrets are encrypted and bound to both owner and provider", async () => {
  const f = fixture();
  await f.store.save("alice", "jira", value);
  const alice = f.rows.get(JSON.stringify(["alice", "jira"]))!;
  assert.ok(!alice.ciphertext.includes(value.credentials.token));
  assert.deepEqual((await f.store.get("alice", "jira"))?.credentials, value.credentials);
  assert.equal(await f.store.get("bob", "jira"), null);
  for (const [owner, provider] of [["bob", "jira"], ["alice", "slack"]] as const) {
    f.rows.set(JSON.stringify([owner, provider]), { ...alice, owner_id: owner, provider });
    await assert.rejects(f.store.get(owner, provider), /cannot be decrypted/);
  }
  alice.ciphertext = `bad.${alice.ciphertext}`;
  await assert.rejects(f.store.get("alice", "jira"), /cannot be decrypted/);
});

test("a dedicated strong integration key is required, never the auth secret", async () => {
  const f = fixture();
  for (const key of ["", "too-short"]) {
    f.env.INTEGRATIONS_KEY = key;
    await assert.rejects(f.store.save("alice", "jira", value), /INTEGRATIONS_KEY/);
  }
  assert.equal(f.rows.size, 0);
});

test("connections preserve identity on settings changes and rotate after account replacement or disconnect", async () => {
  const f = fixture();
  const original = await f.store.save("alice", "jira", value);
  assert.equal(await f.store.save("alice", "jira", { ...value, config: { project: "OTHER" } }), original);
  const replacement = await f.store.save("alice", "jira", { ...value, externalAccountId: "different-account" });
  assert.notEqual(replacement, original);
  await f.store.save("bob", "jira", value);
  await f.store.remove("alice", "jira");
  assert.equal(await f.store.get("alice", "jira"), null);
  assert.ok(await f.store.get("bob", "jira"));
  assert.notEqual(await f.store.save("alice", "jira", value), replacement);
});

test("Jira REST and MCP authorizations cannot consume each other's attempts", async () => {
  const { store } = fixture();
  const mcp = await store.beginState("alice", "jira-mcp", undefined, "registered-client");
  const rest = await store.beginState("alice", "jira");
  await assert.rejects(store.consumeState("alice", "jira", mcp), /expired/);
  assert.equal((await store.consumeState("alice", "jira-mcp", mcp)).clientId, "registered-client");
  assert.equal((await store.consumeState("alice", "jira", rest)).clientId, undefined);
});

test("OAuth state is owner/provider-bound, expires, is single use, and only allows fixed return paths", async () => {
  const f = fixture();
  await assert.rejects(f.store.beginState("alice", "github", "https://evil.example"), /destination/);
  await assert.rejects(f.store.beginState("alice", "github", "toString"), /destination/);
  const state = await f.store.beginState("alice", "github", "/change-impact");
  assert.equal(state.length, 43);
  assert.ok(!f.states.has(state));
  for (const [owner, provider] of [["bob", "github"], ["alice", "slack"]] as [string, IntegrationProvider][]) await assert.rejects(f.store.consumeState(owner, provider, state), /expired|already used/);
  const verifier = await f.store.getStateVerifier("alice", "github", state);
  assert.deepEqual(await f.store.consumeState("alice", "github", state), { verifier, returnTo: "/change-impact" });
  await assert.rejects(f.store.consumeState("alice", "github", state), /expired|already used/);
  const expired = await f.store.beginState("alice", "slack");
  f.advance(600_001);
  await assert.rejects(f.store.consumeState("alice", "slack", expired), /expired|already used/);
  const pending = await f.store.beginState("alice", "github");
  await f.store.remove("alice", "github");
  await assert.rejects(f.store.consumeState("alice", "github", pending), /expired|already used/);
});

test("credential and configuration CAS never overwrite reauthorization or resurrect disconnect", async () => {
  const f = fixture();
  await f.store.save("alice", "github", value);
  assert.equal(await f.store.updateCredentials("alice", "github", { token: "wrong" }, { token: "next" }), false);
  await assert.rejects(f.store.updateConfig("alice", "github", {}, { token: "wrong" }), /changed/);
  assert.equal(await f.store.updateCredentials("alice", "github", value.credentials, { token: "next" }), true);
  assert.deepEqual((await f.store.get("alice", "github"))?.credentials, { token: "next" });
  f.race(() => { f.rows.delete(JSON.stringify(["alice", "github"])); });
  assert.equal(await f.store.updateCredentials("alice", "github", { token: "next" }, { token: "last" }), false);
  await assert.rejects(f.store.updateConfig("alice", "github", {}), /disconnected|changed/);
  await f.store.save("alice", "github", value);
  f.race(() => { f.rows.delete(JSON.stringify(["alice", "github"])); });
  await assert.rejects(f.store.updateConfig("alice", "github", {}, value.credentials), /disconnected|changed/);
  assert.equal(await f.store.get("alice", "github"), null);
});

test("consumed authorization attempts cannot recreate a connection after disconnect", async () => {
  const f = fixture();
  const absent = await f.store.beginState("alice", "github");
  await f.store.consumeState("alice", "github", absent);
  await f.store.remove("alice", "github", null);
  await assert.rejects(f.store.save("alice", "github", value, absent), /disconnected|changed/);
  assert.equal(await f.store.get("alice", "github"), null);

  await f.store.save("alice", "github", value);
  const existing = await f.store.beginState("alice", "github");
  await f.store.consumeState("alice", "github", existing);
  await f.store.remove("alice", "github", value.credentials);
  await assert.rejects(f.store.save("alice", "github", { ...value, credentials: { token: "replacement" } }, existing), /disconnected|changed/);
  assert.equal(await f.store.get("alice", "github"), null);

  const accepted = await f.store.beginState("alice", "github");
  await f.store.consumeState("alice", "github", accepted);
  await f.store.save("alice", "github", value, accepted);
  assert.deepEqual((await f.store.get("alice", "github"))?.credentials, value.credentials);
});

test("disconnect CAS preserves a replacement authorization and its pending state", async () => {
  const f = fixture();
  await f.store.save("alice", "github", value);
  const pending = await f.store.beginState("alice", "github");
  await assert.rejects(f.store.remove("alice", "github", { token: "stale" }), /changed/);
  assert.ok(await f.store.getStateVerifier("alice", "github", pending));
  const row = f.rows.get(JSON.stringify(["alice", "github"]))!;
  f.race(() => { row.ciphertext = "new-authorization"; });
  await assert.rejects(f.store.remove("alice", "github", value.credentials), /changed/);
  assert.ok(f.rows.has(JSON.stringify(["alice", "github"])));
  assert.ok(await f.store.getStateVerifier("alice", "github", pending));
  await f.store.save("alice", "github", value);
  await f.store.remove("alice", "github", value.credentials);
  assert.equal(await f.store.get("alice", "github"), null);
  await assert.rejects(f.store.consumeState("alice", "github", pending), /expired|already used/);
});

test("expected-absence disconnect and unreadable reset preserve replacement rows", async () => {
  const f = fixture();
  await f.store.save("alice", "github", value);
  const key = JSON.stringify(["alice", "github"]);
  const original = f.rows.get(key)!;
  await f.store.remove("alice", "github");
  const pending = await f.store.beginState("alice", "github");
  f.race(() => { f.rows.set(key, { ...original, id: "replacement" }); });
  await assert.rejects(f.store.remove("alice", "github", null), /changed/);
  assert.equal(f.rows.get(key)?.id, "replacement");
  assert.ok(await f.store.getStateVerifier("alice", "github", pending));

  await assert.rejects(f.store.reset("alice", "github"), /changed/);
  const corrupt = f.rows.get(key)!;
  corrupt.ciphertext = "not-decryptable";
  f.race(() => { corrupt.ciphertext = "replacement-ciphertext"; });
  await assert.rejects(f.store.reset("alice", "github"), /changed/);
  assert.equal(f.rows.get(key)?.ciphertext, "replacement-ciphertext");
  corrupt.ciphertext = "not-decryptable";
  await f.store.reset("alice", "github");
  assert.equal(f.rows.has(key), false);
});
