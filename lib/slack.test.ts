import assert from "node:assert/strict";
import test from "node:test";
import { query } from "./db";
import { IntegrationError, integrationStore, type IntegrationProvider, type StoredIntegration } from "./integrations";
import { createSlackService, type SlackEvent } from "./slack";
import type { Session } from "./types";

type Credentials = { botToken: string; botUserId: string; teamId: string; revision: string };
type Config = { channelId?: string; channelName?: string; events: SlackEvent[] };
const env: NodeJS.ProcessEnv = { NODE_ENV: "test", SLACK_CLIENT_ID: "client", SLACK_CLIENT_SECRET: "oauth-secret", INTEGRATIONS_KEY: "dedicated-integration-key-for-tests-only", APP_URL: "https://qa.example" };
const channelId = "C123456789";

function fixture() {
  let saved: StoredIntegration<Credentials, Config> | null = {
    id: "connection-1", ownerId: "owner", provider: "slack", externalAccountId: "T123", displayName: "Test workspace",
    credentials: { botToken: "bot-secret", botUserId: "U123", teamId: "T123", revision: "revision-1" },
    config: { channelId, channelName: "qa", events: ["completed", "failed"] },
  };
  const states = new Map<string, { owner: string; consumed: boolean }>();
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [];
  const replies: (Record<string, unknown> | Error | Response)[] = [];
  const notifications = new Map<string, { status: string; error?: string }>();
  const store: typeof integrationStore = {
    ...integrationStore,
    get: async <T, U>(ownerId: string) => ownerId === saved?.ownerId ? saved as unknown as StoredIntegration<T, U> : null,
    save: async <T, U>(ownerId: string, provider: IntegrationProvider, value: { externalAccountId: string; displayName: string; credentials: T; config: U }, authorizationState?: string) => {
      if (authorizationState !== undefined) {
        const state = states.get(authorizationState);
        if (!state?.consumed || state.owner !== ownerId) throw new IntegrationError("The integration authorization was disconnected or changed. Connect again.", 409);
        states.delete(authorizationState);
      }
      saved = { ...value, ownerId, provider, id: saved?.id ?? "connection-2" } as unknown as StoredIntegration<Credentials, Config>;
      return saved.id;
    },
    updateConfig: async <T>(ownerId: string, _provider: IntegrationProvider, config: T, expectedCredentials?: unknown) => {
      if (ownerId !== saved?.ownerId) throw new IntegrationError("Connect Slack first.", 409);
      if (expectedCredentials && JSON.stringify(expectedCredentials) !== JSON.stringify(saved.credentials)) throw new IntegrationError("Slack connection changed. Reload and try again.", 409);
      saved.config = config as unknown as Config;
    },
    remove: async (ownerId, _provider, expectedCredentials?: unknown) => {
      if (saved?.ownerId !== ownerId) {
        if (expectedCredentials !== undefined) {
          for (const [state, value] of states) if (value.owner === ownerId) states.delete(state);
          return;
        }
        return;
      }
      if (expectedCredentials !== undefined && JSON.stringify(expectedCredentials) !== JSON.stringify(saved.credentials)) throw new IntegrationError("Slack connection changed. Reload and try again.", 409);
      saved = null;
      for (const [state, value] of states) if (value.owner === ownerId) states.delete(state);
    },
    reset: async (ownerId) => {
      if (saved?.ownerId === ownerId) saved = null;
      for (const [state, value] of states) if (value.owner === ownerId) states.delete(state);
    },
    beginState: async (ownerId) => {
      for (const [state, value] of states) if (value.owner === ownerId) states.delete(state);
      const state = `state-${states.size}`; states.set(state, { owner: ownerId, consumed: false }); return state;
    },
    consumeState: async (ownerId, _provider, state) => {
      const pending = states.get(state);
      if (!pending || pending.consumed || pending.owner !== ownerId) throw new IntegrationError("Authorization expired or is invalid.");
      pending.consumed = true;
      return { verifier: "verifier", returnTo: "/settings?tab=integrations" };
    },
  };
  const db: typeof query = async <T>(sql: string, values: unknown[] = []) => {
    const key = JSON.stringify(values.slice(0, 3));
    if (sql.startsWith("insert")) {
      if (notifications.has(key)) return { rows: [], rowCount: 0 };
      notifications.set(key, { status: "sending" });
      return { rows: [{ session_id: values[0] }] as unknown as T[], rowCount: 1 };
    }
    notifications.set(key, sql.includes("status='sent'") ? { status: "sent" } : { status: "failed", error: values[3] as string });
    return { rows: [], rowCount: 1 };
  };
  const fetcher: typeof fetch = async (url, init = {}) => {
    const body = init.headers && (init.headers as Record<string, string>)["Content-Type"] === "application/x-www-form-urlencoded"
      ? Object.fromEntries(new URLSearchParams(String(init.body))) : JSON.parse(String(init.body));
    calls.push({ url: String(url), init, body });
    const reply = replies.shift() ?? { ok: true };
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply : Response.json(reply);
  };
  return {
    service: createSlackService({ store, query: db, fetch: fetcher, env }), store, replies, calls, notifications,
    get saved() { return saved; },
    set saved(value) { saved = value; },
  };
}

function run(overrides: Partial<Session> = {}): Session {
  return {
    id: "run&next=https://evil.example/#x", ownerId: "owner", prompt: "<!channel> secret target", status: "complete", createdAt: 1,
    events: [], bugs: [], videos: [], slackConnectionId: "connection-1", slackConnectionRevision: "revision-1", slackChannelId: channelId, slackEvents: ["completed", "failed"], ...overrides,
  };
}

test("Slack OAuth binds a single-use state to its owner and fixes scopes and callback origin", async () => {
  const f = fixture();
  const authorize = new URL(await f.service.beginConnect("owner"));
  assert.equal(authorize.origin, "https://slack.com");
  assert.equal(authorize.searchParams.get("scope"), "chat:write,channels:read,groups:read");
  assert.equal(authorize.searchParams.get("redirect_uri"), "https://qa.example/api/integrations/slack/callback");
  const state = authorize.searchParams.get("state")!;
  await assert.rejects(f.service.finishConnect("other-owner", "code", state), IntegrationError);
  assert.equal(f.calls.length, 0);
  f.replies.push({ ok: true, access_token: "new-bot-secret", bot_user_id: "U123", team: { id: "T123", name: "Connected workspace" }, scope: "chat:write,channels:read,groups:read" });
  await f.service.finishConnect("owner", "code", state);
  assert.equal(f.calls[0].url, "https://slack.com/api/oauth.v2.access");
  assert.equal(f.calls[0].init.redirect, "error");
  assert.ok(f.calls[0].init.signal instanceof AbortSignal);
  assert.equal(f.saved?.credentials.botToken, "new-bot-secret");
  assert.notEqual(f.saved?.credentials.revision, "revision-1");
  assert.deepEqual(f.saved?.config.events, []);
  await assert.rejects(f.service.finishConnect("owner", "code", state), IntegrationError);
  const status = await f.service.getStatus("owner");
  assert.equal(status.displayName, "Connected workspace");
  assert.equal(JSON.stringify(status).includes("secret"), false);
  assert.equal(JSON.stringify(status).includes("revision"), false);
  assert.deepEqual(await f.service.getStatus("another-owner"), { configured: true, connected: false });
});

test("Declined OAuth consumes state and rejects missing permissions without changing the connection", async () => {
  const f = fixture();
  const state = new URL(await f.service.beginConnect("owner")).searchParams.get("state")!;
  await assert.rejects(f.service.finishConnect("owner", "", state, true), /not completed/);
  await assert.rejects(f.service.finishConnect("owner", "code", state), /expired/);
  const next = new URL(await f.service.beginConnect("owner")).searchParams.get("state")!;
  f.replies.push({ ok: true, access_token: "incomplete-secret", bot_user_id: "U123", team: { id: "T123" }, scope: "chat:write" });
  await assert.rejects(f.service.finishConnect("owner", "code", next), /permissions/);
  assert.equal(f.saved?.credentials.botToken, "bot-secret");
});

test("disconnect during Slack OAuth cannot recreate credentials and expiring grants are rejected", async () => {
  for (const existing of [false, true]) {
    const f = fixture();
    if (!existing) f.saved = null;
    const state = new URL(await f.service.beginConnect("owner")).searchParams.get("state")!;
    const response = Response.json({});
    response.json = async () => {
      await f.service.disconnect("owner");
      return { ok: true, access_token: "new-bot-secret", bot_user_id: "U123", team: { id: "T123" }, scope: "chat:write,channels:read,groups:read" };
    };
    f.replies.push(response);
    await assert.rejects(f.service.finishConnect("owner", "code", state), /disconnected|changed/);
    assert.equal(f.saved, null);
  }

  const f = fixture();
  const state = new URL(await f.service.beginConnect("owner")).searchParams.get("state")!;
  f.replies.push({ ok: true, access_token: "expiring-bot-secret", refresh_token: "refresh-secret", expires_in: 3600, bot_user_id: "U123", team: { id: "T123" }, scope: "chat:write,channels:read,groups:read" });
  await assert.rejects(f.service.finishConnect("owner", "code", state), /token rotation/);
  assert.equal(f.saved?.credentials.botToken, "bot-secret");
});

test("Channel listing paginates bot memberships including private channels and settings require active membership", async () => {
  const f = fixture();
  f.replies.push({ ok: true, channels: [{ id: "G123456789", name: "private-qa", is_private: true }, { id: channelId, name: "archived", is_archived: true }], response_metadata: { next_cursor: "next-page" } });
  assert.deepEqual(await f.service.listChannels("owner", "previous-page"), { channels: [{ id: "G123456789", name: "private-qa", isPrivate: true }], nextCursor: "next-page" });
  assert.equal(f.calls[0].url, "https://slack.com/api/users.conversations");
  assert.equal(f.calls[0].body.cursor, "previous-page");
  assert.equal(f.calls[0].body.types, "public_channel,private_channel");
  assert.match(String((f.calls[0].init.headers as Record<string, string>)["Content-Type"]), /application\/x-www-form-urlencoded/);
  for (const events of [["stopped"], ["completed", "completed"], "completed", null]) {
    await assert.rejects(f.service.updateSettings("owner", { channelId, events }), /Choose completed/);
  }
  const previous = f.saved?.config;
  for (const channel of [{ id: channelId, name: "qa", is_member: false }, { id: channelId, name: "qa", is_member: true, is_archived: true }]) {
    f.replies.push({ ok: true, channel });
    await assert.rejects(f.service.updateSettings("owner", { channelId, events: ["completed"] }), /Invite the Slack bot/);
    assert.equal(f.saved?.config, previous);
  }
  f.replies.push({ ok: true, channel: { id: channelId, name: "qa-renamed", is_member: true } });
  const result = await f.service.updateSettings("owner", { channelId, events: [] });
  assert.equal(result.channelName, "qa-renamed");
  assert.deepEqual(result.events, []);
  assert.match(String((f.calls.at(-1)!.init.headers as Record<string, string>)["Content-Type"]), /application\/x-www-form-urlencoded/);
  assert.equal(await f.service.captureConnectionSnapshot("owner"), undefined);
});

test("A settings save cannot configure a replacement connection using the old bot's membership", async () => {
  const f = fixture();
  const response = Response.json({ ok: true });
  response.json = async () => {
    f.saved = {
      ...f.saved!,
      credentials: { ...f.saved!.credentials, botToken: "replacement-secret", revision: "replacement-revision" },
      config: { events: [] },
    };
    return { ok: true, channel: { id: channelId, name: "old-workspace-channel", is_member: true } };
  };
  f.replies.push(response);
  await assert.rejects(f.service.updateSettings("owner", { channelId, events: ["completed"] }), (error: unknown) => error instanceof IntegrationError && error.status === 409);
  assert.deepEqual(f.saved?.config, { events: [] });
});

test("Disconnect deletes local credentials even when remote revocation fails without exposing provider text", async () => {
  const f = fixture();
  f.replies.push({ ok: false, error: "bot-secret echoed by upstream" });
  const result = await f.service.disconnect("owner");
  assert.equal(result.disconnected, true);
  assert.equal(result.revoked, false);
  assert.match(result.warning!, /Disconnected locally/);
  assert.equal(JSON.stringify(result).includes("bot-secret"), false);
  assert.equal(f.saved, null);
  assert.equal(f.calls[0].url, "https://slack.com/api/auth.revoke");
  assert.match(String((f.calls[0].init.headers as Record<string, string>)["Content-Type"]), /application\/x-www-form-urlencoded/);
});

test("Disconnect cannot delete a connection reauthorized while Slack revocation was pending", async () => {
  const f = fixture();
  const response = Response.json({ ok: true });
  response.json = async () => {
    f.saved = { ...f.saved!, credentials: { ...f.saved!.credentials, botToken: "replacement-secret", revision: "replacement-revision" } };
    return { ok: true };
  };
  f.replies.push(response);
  await assert.rejects(f.service.disconnect("owner"), (error: unknown) => error instanceof IntegrationError && error.status === 409);
  assert.equal(f.saved?.credentials.botToken, "replacement-secret");
  assert.equal(f.calls[0].init.headers && (f.calls[0].init.headers as Record<string, string>).Authorization, "Bearer bot-secret");
});

test("Disconnect resets corrupt ciphertext locally but preserves connections on database or key configuration outages", async () => {
  const corrupt = fixture();
  corrupt.store.get = async () => { throw new IntegrationError("This connection cannot be decrypted. Reconnect the integration.", 409); };
  assert.deepEqual(await corrupt.service.getStatus("owner"), { configured: true, connected: false, recoveryRequired: true });
  const result = await corrupt.service.disconnect("owner");
  assert.equal(result.revoked, false);
  assert.match(result.warning!, /Disconnected locally/);
  assert.equal(corrupt.saved, null);
  assert.equal(corrupt.calls.length, 0);
  for (const error of [new Error("database unavailable"), new IntegrationError("Set the integration encryption key.", 503)]) {
    const unavailable = fixture();
    unavailable.store.get = async () => { throw error; };
    await assert.rejects(unavailable.service.disconnect("owner"), (actual: unknown) => actual === error);
    assert.equal(unavailable.saved?.credentials.botToken, "bot-secret");
    assert.equal(unavailable.calls.length, 0);
  }
});

test("Notification claims allow one post across concurrent calls and use plain text with a trusted encoded run link", async () => {
  const f = fixture();
  assert.deepEqual(await f.service.captureConnectionSnapshot("owner"), { slackConnectionId: "connection-1", slackConnectionRevision: "revision-1", slackChannelId: channelId, slackEvents: ["completed", "failed"] });
  const session = run();
  await Promise.all([f.service.notifyRun(session), f.service.notifyRun(session)]);
  assert.equal(f.calls.length, 1);
  assert.equal([...f.notifications.values()][0].status, "sent");
  const post = f.calls[0];
  assert.equal(post.url, "https://slack.com/api/chat.postMessage");
  assert.match(String((post.init.headers as Record<string, string>)["Content-Type"]), /application\/json/);
  assert.equal(post.body.channel, channelId);
  assert.equal(post.body.mrkdwn, false);
  assert.equal(post.body.parse, "none");
  assert.equal(post.body.unfurl_links, false);
  const blocks = post.body.blocks as { type: string; text?: { type: string; text: string }; elements?: { url: string }[] }[];
  assert.equal(blocks[0].text?.type, "plain_text");
  assert.equal(JSON.stringify(post.body).includes(session.prompt), false);
  const link = new URL(blocks[1].elements![0].url);
  assert.equal(link.origin, env.APP_URL);
  assert.equal(link.pathname, "/exploration/live");
  assert.equal(link.searchParams.get("session"), session.id);
  assert.equal(link.searchParams.size, 1);
  assert.equal(link.hash, "");
});

test("Notification destinations stay pinned to the run-start connection, channel and event policy", async () => {
  const f = fixture();
  for (const session of [run({ status: "stopped" }), run({ status: "running" }), run({ parentId: "parent" }), run({ ownerId: "other-owner" }), run({ slackConnectionId: undefined }), run({ slackConnectionRevision: undefined }), run({ slackChannelId: undefined }), run({ slackEvents: undefined }), run({ slackConnectionRevision: "new-token-revision" })]) {
    await f.service.notifyRun(session);
  }
  f.saved!.credentials.revision = "replacement-token-revision";
  await f.service.notifyRun(run());
  assert.equal(f.calls.length, 0);
  assert.equal(f.notifications.size, 0);

  f.saved!.credentials.revision = "revision-1";
  f.saved!.config = { channelId: "C987654321", channelName: "new-channel", events: ["completed"] };
  await f.service.notifyRun(run({ id: "old-failed", status: "error" }));
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].body.channel, channelId);
  assert.match(String(f.calls[0].body.text), /failed/);

  const next = await f.service.captureConnectionSnapshot("owner");
  await f.service.notifyRun(run({ id: "new-failed", status: "error", ...next }));
  assert.equal(f.calls.length, 1);
  await f.service.notifyRun(run({ id: "new-complete", ...next }));
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].body.channel, "C987654321");
});

test("Slack network failures record only safe notification errors and never retry an ambiguous delivery", async () => {
  const f = fixture();
  f.replies.push(new Error("bot-secret and session payload from transport"));
  await f.service.notifyRun(run());
  assert.equal([...f.notifications.values()][0].status, "failed");
  assert.equal(JSON.stringify([...f.notifications.values()]).includes("bot-secret"), false);
  await f.service.notifyRun(run());
  assert.equal(f.calls.length, 1);
  const dbFailure = createSlackService({ store: f.store, query: async () => { throw new Error("database down"); }, env });
  await dbFailure.notifyRun(run());
});

test("Unsafe application origins prevent OAuth and message links, and Slack redirect failures stay safe", async () => {
  const f = fixture();
  for (const APP_URL of ["https://qa.example@evil.example/path", "javascript:alert(1)", "http://qa.example", "https://qa.example/?next=https://evil.example"]) {
    const service = createSlackService({ store: f.store, env: { ...env, APP_URL } });
    const status = await service.getStatus("owner");
    assert.equal(status.configured, false);
    assert.equal(status.connected, true);
    await assert.rejects(service.beginConnect("owner"), /not configured/);
  }
  f.replies.push(new Error("redirected bot-secret"));
  await assert.rejects(f.service.listChannels("owner"), (error: unknown) => error instanceof IntegrationError && error.status === 502 && !error.message.includes("bot-secret"));
  f.replies.push(new Response(null, { status: 429 }));
  await assert.rejects(f.service.listChannels("owner"), (error: unknown) => error instanceof IntegrationError && error.status === 429);
});
