import assert from "node:assert/strict";
import test from "node:test";
import type pg from "pg";
import type { Session } from "./types";

test("run startup pins Slack authorization and only persisted terminal parent runs notify once", async (t) => {
  const global = globalThis as typeof globalThis & { __qaPool?: pg.Pool };
  const previousPool = global.__qaPool;
  const previousEnv = { RUNNER_MODE: process.env.RUNNER_MODE, INTEGRATIONS_KEY: process.env.INTEGRATIONS_KEY, APP_URL: process.env.APP_URL };
  process.env.RUNNER_MODE = "queue";
  process.env.INTEGRATIONS_KEY = "dedicated-integration-key-for-lifecycle-tests";
  process.env.APP_URL = "https://qa.example";
  let connection: Record<string, unknown> | undefined;
  const persisted = new Map<string, Session>();
  const claimed = new Set<string>();
  const posts: { channel: string; text: string }[] = [];
  global.__qaPool = { query: async (sql: string, values: unknown[] = []) => {
    if (sql.startsWith("insert into qa_integration_connections")) {
      const row = { id: "11111111-1111-4111-8111-111111111111", owner_id: values[0], provider: values[1], external_account_id: values[2], display_name: values[3], ciphertext: values[4], config: JSON.parse(String(values[5])) };
      connection = row;
      return { rows: [{ id: row.id }], rowCount: 1 };
    }
    if (sql.includes("from qa_integration_connections")) return { rows: connection && connection.owner_id === values[0] && connection.provider === values[1] ? [connection] : [], rowCount: 1 };
    if (sql.includes("insert into qa_sessions")) persisted.set(String(values[0]), JSON.parse(String(values[12])));
    if (sql.includes("insert into qa_integration_notifications")) {
      assert.notEqual(persisted.get(String(values[0]))?.status, "running", "notification cannot precede terminal persistence");
      const key = JSON.stringify(values);
      if (claimed.has(key)) return { rows: [], rowCount: 0 };
      claimed.add(key);
      return { rows: [{ session_id: values[0] }], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  } } as unknown as pg.Pool;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://slack.com/api/chat.postMessage");
    posts.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true });
  });
  try {
    // These modules capture the default fetch at evaluation, so load them after installing the mock.
    const { integrationStore } = await import("./integrations");
    const { startSession } = await import("./agent");
    const { saveSession } = await import("./store");
    await integrationStore.save("alice", "slack", { externalAccountId: "T123", displayName: "Workspace", credentials: { botToken: "private-token", botUserId: "U123", teamId: "T123", revision: "auth-1" }, config: { channelId: "C123456789", channelName: "qa", events: ["completed", "failed"] } });
    const run = await startSession("Test checkout", "alice");
    assert.equal(run.slackConnectionId, connection?.id);
    assert.equal(run.slackConnectionRevision, "auth-1");
    assert.equal(run.slackChannelId, "C123456789");
    assert.deepEqual(run.slackEvents, ["completed", "failed"]);
    assert.equal(posts.length, 0);
    assert.ok(!JSON.stringify(persisted.get(run.id)).includes("private-token"));
    connection!.config = { channelId: "C987654321", channelName: "new-channel", events: ["failed"] };
    run.status = "complete";
    await Promise.all([saveSession(run), saveSession(run)]);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].channel, "C123456789");
    assert.match(posts[0].text, /completed/);
    const failed = await startSession("Test errors", "alice");
    failed.status = "error";
    await saveSession(failed);
    assert.equal(posts.length, 2);
    assert.equal(posts[1].channel, "C987654321");
    assert.match(posts[1].text, /failed/);
    const stopped = await startSession("Cancelled run", "alice");
    stopped.status = "stopped";
    await saveSession(stopped);
    await saveSession({ ...run, id: "childsession", parentId: run.id });
    const otherOwner = await startSession("Other owner", "bob");
    assert.equal(otherOwner.slackConnectionId, undefined);
    otherOwner.status = "complete";
    await saveSession(otherOwner);
    assert.equal(posts.length, 2);
  } finally {
    global.__qaPool = previousPool;
    for (const [key, value] of Object.entries(previousEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
