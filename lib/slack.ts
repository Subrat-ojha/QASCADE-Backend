import { randomUUID } from "node:crypto";
import { query } from "./db";
import { IntegrationError, integrationStore } from "./integrations";
import type { Session } from "./types";

export type SlackEvent = "completed" | "failed";
export type SlackChannel = { id: string; name: string; isPrivate: boolean };
type SlackCredentials = { botToken: string; botUserId: string; teamId: string; revision: string };
type SlackConfig = { channelId?: string; channelName?: string; events: SlackEvent[] };
type SlackConversation = { id?: string; name?: string; is_member?: boolean; is_archived?: boolean; is_private?: boolean };
type SlackResponse = {
  ok?: boolean;
  error?: string;
  access_token?: string;
  bot_user_id?: string;
  scope?: string;
  expires_in?: number;
  refresh_token?: string;
  team?: { id?: string; name?: string };
  channels?: SlackConversation[];
  channel?: SlackConversation;
  response_metadata?: { next_cursor?: string };
};
export type SlackConnectionSnapshot = { slackConnectionId: string; slackConnectionRevision: string; slackChannelId: string; slackEvents: SlackEvent[] };

const SETTINGS = "/settings?tab=integrations";
const SCOPES = ["chat:write", "channels:read", "groups:read"];
const CHANNEL_ID = /^[CG][A-Z0-9]{8,}$/;
const SAFE_API_ERRORS: Record<string, string> = {
  invalid_auth: "Slack authorization expired. Reconnect Slack.",
  token_revoked: "Slack authorization was revoked. Reconnect Slack.",
  token_expired: "Slack authorization expired. Reconnect Slack with token rotation disabled.",
  account_inactive: "The Slack account is inactive. Reconnect Slack.",
  missing_scope: "Slack permissions are incomplete. Reconnect Slack.",
  not_in_channel: "Invite the Slack bot to the selected channel first.",
  channel_not_found: "The selected Slack channel is not accessible to the bot.",
  is_archived: "Choose a channel that is not archived.",
  ratelimited: "Slack is rate limiting requests. Try again later.",
};

function appUrl(env: NodeJS.ProcessEnv) {
  try {
    const url = new URL(env.APP_URL ?? "");
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new Error();
    return url;
  } catch {
    throw new IntegrationError("Set APP_URL to the public application origin (HTTPS, or localhost for development).", 503);
  }
}

export function createSlackService(overrides: {
  store?: typeof integrationStore;
  query?: typeof query;
  fetch?: typeof fetch;
  env?: NodeJS.ProcessEnv;
} = {}) {
  const store = overrides.store ?? integrationStore;
  const db = overrides.query ?? query;
  const request = overrides.fetch ?? fetch;
  const env = overrides.env ?? process.env;

  function configured() {
    if (!env.SLACK_CLIENT_ID || !env.SLACK_CLIENT_SECRET || (env.INTEGRATIONS_KEY?.length ?? 0) < 32) return false;
    try { appUrl(env); return true; } catch { return false; }
  }

  function oauthConfig() {
    if (!configured()) throw new IntegrationError("Slack is not configured on this server.", 503);
    return { clientId: env.SLACK_CLIENT_ID!, clientSecret: env.SLACK_CLIENT_SECRET!, redirectUri: new URL("/api/integrations/slack/callback", appUrl(env)).href };
  }

  // Method names are constants supplied below, never URLs supplied by a user or Slack.
  async function api(method: "oauth.v2.access" | "users.conversations" | "conversations.info" | "auth.revoke" | "chat.postMessage", token?: string, fields: Record<string, unknown> = {}, form = false): Promise<SlackResponse> {
    let response: Response;
    try {
      response = await request(`https://slack.com/api/${method}`, {
        method: "POST",
        headers: { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json; charset=utf-8", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: form ? new URLSearchParams(fields as Record<string, string>).toString() : JSON.stringify(fields),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      });
    } catch {
      throw new IntegrationError("Could not reach Slack. Try again later.", 502);
    }
    if (!response.ok) throw new IntegrationError(response.status === 429 ? SAFE_API_ERRORS.ratelimited : "Slack could not complete the request.", response.status === 429 ? 429 : 502);
    let body: SlackResponse;
    try { body = await response.json() as SlackResponse; }
    catch { throw new IntegrationError("Slack returned an invalid response.", 502); }
    if (!body || body.ok !== true) throw new IntegrationError(SAFE_API_ERRORS[body?.error ?? ""] ?? "Slack could not complete the request.", 502);
    return body;
  }

  async function connection(ownerId: string) {
    const saved = await store.get<SlackCredentials, SlackConfig>(ownerId, "slack");
    if (!saved) throw new IntegrationError("Connect Slack first.", 409);
    return saved;
  }

  async function getStatus(ownerId: string) {
    const ready = configured();
    if ((env.INTEGRATIONS_KEY?.length ?? 0) < 32) return { configured: false, connected: false };
    let saved;
    try { saved = await store.get<SlackCredentials, SlackConfig>(ownerId, "slack"); }
    catch (error) {
      if (error instanceof IntegrationError && error.status === 409) return { configured: ready, connected: false, recoveryRequired: true };
      throw error;
    }
    if (!saved) return { configured: ready, connected: false };
    return {
      configured: ready, connected: true, connectionId: saved.id, displayName: saved.displayName,
      channelId: saved.config.channelId, channelName: saved.config.channelName, events: saved.config.events,
    };
  }

  async function beginConnect(ownerId: string) {
    const config = oauthConfig();
    const state = await store.beginState(ownerId, "slack", SETTINGS);
    const url = new URL("https://slack.com/oauth/v2/authorize");
    url.search = new URLSearchParams({ client_id: config.clientId, scope: SCOPES.join(","), redirect_uri: config.redirectUri, state }).toString();
    return url.href;
  }

  async function finishConnect(ownerId: string, code: string, state: string, declined = false) {
    await store.consumeState(ownerId, "slack", state);
    if (declined || !code || code.length > 2048) throw new IntegrationError("Slack authorization was not completed.");
    const config = oauthConfig();
    const result = await api("oauth.v2.access", undefined, { client_id: config.clientId, client_secret: config.clientSecret, code, redirect_uri: config.redirectUri }, true);
    if (!result.access_token || !result.bot_user_id || !result.team?.id || !SCOPES.every((scope) => result.scope?.split(",").includes(scope))) {
      throw new IntegrationError("Slack did not grant the required bot permissions. Reconnect Slack.", 502);
    }
    if (result.expires_in !== undefined || result.refresh_token) {
      throw new IntegrationError("Slack token rotation is not supported. Disable token rotation for this app, then reconnect.", 400);
    }
    await store.save(ownerId, "slack", {
      externalAccountId: result.team.id,
      displayName: result.team.name || result.team.id,
      credentials: { botToken: result.access_token, botUserId: result.bot_user_id, teamId: result.team.id, revision: randomUUID() } satisfies SlackCredentials,
      // An authorization is a new notification destination lifetime, even for the same workspace.
      config: { events: [] } satisfies SlackConfig,
    }, state);
  }

  async function listChannels(ownerId: string, cursor = "") {
    if (cursor.length > 2048) throw new IntegrationError("Invalid Slack channel cursor.");
    const saved = await connection(ownerId);
    const result = await api("users.conversations", saved.credentials.botToken, { types: "public_channel,private_channel", exclude_archived: true, limit: 200, ...(cursor ? { cursor } : {}) }, true);
    const channels: SlackChannel[] = (result.channels ?? []).filter((channel) => channel.id && channel.name && !channel.is_archived).map((channel) => ({ id: channel.id!, name: channel.name!, isPrivate: channel.is_private === true }));
    return { channels, ...(result.response_metadata?.next_cursor ? { nextCursor: result.response_metadata.next_cursor } : {}) };
  }

  async function updateSettings(ownerId: string, input: unknown) {
    if (!input || typeof input !== "object") throw new IntegrationError("Choose a Slack channel and notification events.");
    const { channelId, events } = input as { channelId?: unknown; events?: unknown };
    if (typeof channelId !== "string" || !CHANNEL_ID.test(channelId)) throw new IntegrationError("Choose a valid Slack channel.");
    if (!Array.isArray(events) || events.some((event) => event !== "completed" && event !== "failed") || new Set(events).size !== events.length) {
      throw new IntegrationError("Choose completed and/or failed notifications; use an empty selection to pause notifications.");
    }
    const saved = await connection(ownerId);
    const result = await api("conversations.info", saved.credentials.botToken, { channel: channelId }, true);
    if (result.channel?.id !== channelId || result.channel.is_member !== true || result.channel.is_archived || !result.channel.name) {
      throw new IntegrationError("Invite the Slack bot to an active channel before selecting it.");
    }
    await store.updateConfig(ownerId, "slack", { channelId, channelName: result.channel.name, events: events as SlackEvent[] }, saved.credentials);
    return getStatus(ownerId);
  }

  async function disconnect(ownerId: string) {
    let credentials: SlackCredentials | undefined;
    let unreadable = false;
    try { credentials = (await store.get<SlackCredentials, SlackConfig>(ownerId, "slack"))?.credentials; }
    catch (error) {
      // A corrupt encrypted connection can be reset locally; configuration/database outages cannot.
      if (!(error instanceof IntegrationError) || error.status !== 409) throw error;
      unreadable = true;
    }
    let revoked = !unreadable;
    if (credentials) {
      try { await api("auth.revoke", credentials.botToken, {}, true); }
      catch { revoked = false; }
    }
    // Compare the captured token before deleting: OAuth may have replaced it during revocation.
    if (unreadable) await store.reset(ownerId, "slack");
    else await store.remove(ownerId, "slack", credentials ?? null);
    return { disconnected: true as const, revoked, ...(!revoked ? { warning: "Disconnected locally, but Slack token revocation could not be confirmed. Remove the app from Slack to revoke its access." } : {}) };
  }

  async function captureConnectionSnapshot(ownerId: string): Promise<SlackConnectionSnapshot | undefined> {
    try {
      const saved = await store.get<SlackCredentials, SlackConfig>(ownerId, "slack");
      if (!saved?.config.channelId || !saved.config.events.length || !saved.credentials.revision) return undefined;
      return { slackConnectionId: saved.id, slackConnectionRevision: saved.credentials.revision, slackChannelId: saved.config.channelId, slackEvents: [...saved.config.events] };
    } catch { return undefined; }
  }

  // At-most-once claim: ambiguous network failures are not retried, avoiding duplicate posts.
  // "Failed" means status=error; stopped/running runs and worker sessions never notify.
  async function notifyRun(session: Session): Promise<void> {
    const event: SlackEvent | undefined = session.status === "complete" ? "completed" : session.status === "error" ? "failed" : undefined;
    if (!event || session.parentId || !session.ownerId || !session.slackConnectionId || !session.slackConnectionRevision || !session.slackChannelId || !session.slackEvents) return;
    let claimed = false;
    try {
      const saved = await store.get<SlackCredentials, SlackConfig>(session.ownerId, "slack");
      if (!saved || saved.id !== session.slackConnectionId || saved.credentials.revision !== session.slackConnectionRevision || !session.slackEvents.includes(event)) return;
      const result = await db<{ session_id: string }>(
        `insert into qa_integration_notifications(session_id, connection_id, event, status)
         values ($1, $2, $3, 'sending') on conflict (session_id, connection_id, event) do nothing returning session_id`,
        [session.id, saved.id, event],
      );
      if (!result.rows.length) return;
      claimed = true;
      const url = new URL("/exploration/live", appUrl(env));
      url.searchParams.set("session", session.id);
      const text = `QA run ${event === "completed" ? "completed" : "failed"}. Findings: ${session.bugs.length}.`;
      await api("chat.postMessage", saved.credentials.botToken, {
        channel: session.slackChannelId, text, mrkdwn: false, parse: "none", link_names: false,
        unfurl_links: false, unfurl_media: false,
        blocks: [
          { type: "section", text: { type: "plain_text", text, emoji: false } },
          { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "View run", emoji: false }, url: url.href }] },
        ],
      });
      await db("update qa_integration_notifications set status='sent', error=null where session_id=$1 and connection_id=$2 and event=$3", [session.id, saved.id, event]);
    } catch {
      if (claimed) {
        try {
          await db("update qa_integration_notifications set status='failed', error=$4 where session_id=$1 and connection_id=$2 and event=$3", [session.id, session.slackConnectionId, event, "Slack notification delivery could not be confirmed."]);
        } catch { /* Notification storage outages must not affect the completed test run. */ }
      }
    }
  }

  return { getStatus, beginConnect, finishConnect, listChannels, updateSettings, disconnect, captureConnectionSnapshot, notifyRun };
}

const slack = createSlackService();
export const getSlackConnection = slack.getStatus;
export const beginSlackConnect = slack.beginConnect;
export const finishSlackConnect = slack.finishConnect;
export const listSlackChannels = slack.listChannels;
export const updateSlackSettings = slack.updateSettings;
export const disconnectSlack = slack.disconnect;
export const captureSlackConnectionSnapshot = slack.captureConnectionSnapshot;
export const notifySlackRun = slack.notifyRun;
