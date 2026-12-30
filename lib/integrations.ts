import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { query } from "./db";

export type IntegrationProvider = "jira" | "jira-mcp" | "github" | "slack";
export type StoredIntegration<Credentials, Config> = {
  id: string; ownerId: string; provider: IntegrationProvider; externalAccountId: string;
  displayName: string; credentials: Credentials; config: Config;
};
export class IntegrationError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); this.name = "IntegrationError"; }
}
type Dependencies = { query: typeof query; env: NodeJS.ProcessEnv; now: () => number };
type Row = { id: string; owner_id: string; provider: IntegrationProvider; external_account_id: string; display_name: string; ciphertext: string; config: unknown };
const hash = (value: string) => createHash("sha256").update(value).digest("base64url");
const returnPaths: Record<string, true> = { "/settings?tab=integrations": true, "/change-impact": true };

export function createIntegrationStore(overrides: Partial<Dependencies> = {}) {
  const deps = { query, env: process.env, now: Date.now, ...overrides };
  function key() {
    const secret = deps.env.INTEGRATIONS_KEY;
    if (!secret || secret.length < 32) throw new IntegrationError("Set a dedicated INTEGRATIONS_KEY of at least 32 characters on the web server and worker.", 503);
    return Buffer.from(hkdfSync("sha256", secret, "qascade", "integrations-v1", 32));
  }
  function encrypt(ownerId: string, provider: IntegrationProvider, credentials: unknown) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key(), iv);
    cipher.setAAD(Buffer.from(JSON.stringify([ownerId, provider])));
    const bytes = Buffer.concat([cipher.update(JSON.stringify(credentials), "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), bytes].map((part) => part.toString("base64")).join(".");
  }
  function decrypt<T>(ownerId: string, provider: IntegrationProvider, ciphertext: string): T {
    const secret = key();
    try {
      const parts = ciphertext.split(".");
      if (parts.length !== 3) throw new Error();
      const [iv, tag, bytes] = parts.map((part) => Buffer.from(part, "base64"));
      const decipher = createDecipheriv("aes-256-gcm", secret, iv);
      decipher.setAAD(Buffer.from(JSON.stringify([ownerId, provider])));
      decipher.setAuthTag(tag);
      return JSON.parse(Buffer.concat([decipher.update(bytes), decipher.final()]).toString("utf8")) as T;
    } catch { throw new IntegrationError("This connection cannot be decrypted. Reconnect the integration.", 409); }
  }
  async function get<Credentials, Config>(ownerId: string, provider: IntegrationProvider): Promise<StoredIntegration<Credentials, Config> | null> {
    const { rows } = await deps.query<Row>("select id, owner_id, provider, external_account_id, display_name, ciphertext, config from qa_integration_connections where owner_id = $1 and provider = $2", [ownerId, provider]);
    const row = rows[0];
    return row ? { id: row.id, ownerId: row.owner_id, provider: row.provider, externalAccountId: row.external_account_id, displayName: row.display_name, credentials: decrypt<Credentials>(ownerId, provider, row.ciphertext), config: row.config as Config } : null;
  }
  async function save<Credentials, Config>(ownerId: string, provider: IntegrationProvider, value: { externalAccountId: string; displayName: string; credentials: Credentials; config: Config }, authorizationState?: string): Promise<string> {
    const ciphertext = encrypt(ownerId, provider, value.credentials);
    const values = [ownerId, provider, value.externalAccountId, value.displayName, ciphertext, JSON.stringify(value.config)];
    if (authorizationState !== undefined) {
      validState(authorizationState);
      // A consumed attempt survives until this final save. Disconnect deletes it, so an
      // already-consumed callback cannot recreate credentials after disconnect returns.
      const { rows } = await deps.query<{ id: string }>(`with attempt as (
        delete from qa_integration_oauth_states
        where state_hash = $7 and owner_id = $1 and provider = $2 and consumed_at is not null and expires_at > now()
        returning state_hash
      ), saved as (
        insert into qa_integration_connections (owner_id, provider, external_account_id, display_name, ciphertext, config)
        select $1, $2, $3, $4, $5, $6::jsonb where exists (select 1 from attempt)
        on conflict (owner_id, provider) do update set
          id = case when qa_integration_connections.external_account_id = excluded.external_account_id then qa_integration_connections.id else gen_random_uuid() end,
          external_account_id = excluded.external_account_id, display_name = excluded.display_name,
          ciphertext = excluded.ciphertext, config = excluded.config, updated_at = now()
        returning id
      ) select id from saved`, [...values, hash(authorizationState)]);
      if (!rows[0]) throw new IntegrationError("The integration authorization was disconnected or changed. Connect again.", 409);
      return rows[0].id;
    }
    const { rows } = await deps.query<{ id: string }>(`insert into qa_integration_connections (owner_id, provider, external_account_id, display_name, ciphertext, config)
      values ($1, $2, $3, $4, $5, $6::jsonb)
      on conflict (owner_id, provider) do update set
        id = case when qa_integration_connections.external_account_id = excluded.external_account_id then qa_integration_connections.id else gen_random_uuid() end,
        external_account_id = excluded.external_account_id, display_name = excluded.display_name,
        ciphertext = excluded.ciphertext, config = excluded.config, updated_at = now()
      returning id`, values);
    return rows[0].id;
  }
  async function updateConfig<Config>(ownerId: string, provider: IntegrationProvider, config: Config, expectedCredentials?: unknown): Promise<void> {
    let ciphertext: string | null = null;
    if (expectedCredentials !== undefined) {
      const { rows } = await deps.query<{ ciphertext: string }>("select ciphertext from qa_integration_connections where owner_id = $1 and provider = $2", [ownerId, provider]);
      if (!rows[0] || JSON.stringify(decrypt(ownerId, provider, rows[0].ciphertext)) !== JSON.stringify(expectedCredentials)) throw new IntegrationError("The integration changed. Reload its settings.", 409);
      ciphertext = rows[0].ciphertext;
    }
    const { rowCount } = await deps.query("update qa_integration_connections set config = $3::jsonb, updated_at = now() where owner_id = $1 and provider = $2 and ($4::text is null or ciphertext = $4)", [ownerId, provider, JSON.stringify(config), ciphertext]);
    if (!rowCount) throw new IntegrationError("The integration was disconnected or changed. Reload its settings.", 409);
  }
  async function updateCredentials<Credentials>(ownerId: string, provider: IntegrationProvider, expectedCredentials: Credentials, newCredentials: Credentials): Promise<boolean> {
    const { rows } = await deps.query<{ ciphertext: string }>("select ciphertext from qa_integration_connections where owner_id = $1 and provider = $2", [ownerId, provider]);
    if (!rows[0] || JSON.stringify(decrypt(ownerId, provider, rows[0].ciphertext)) !== JSON.stringify(expectedCredentials)) return false;
    const { rowCount } = await deps.query("update qa_integration_connections set ciphertext = $4, updated_at = now() where owner_id = $1 and provider = $2 and ciphertext = $3", [ownerId, provider, rows[0].ciphertext, encrypt(ownerId, provider, newCredentials)]);
    return !!rowCount;
  }
  async function removeCiphertext(ownerId: string, provider: IntegrationProvider, ciphertext: string) {
    const removed = await deps.query(`with removed as (
      delete from qa_integration_connections where owner_id = $1 and provider = $2 and ciphertext = $3 returning owner_id
    ), states as (
      delete from qa_integration_oauth_states where owner_id = $1 and provider = $2 and exists (select 1 from removed)
    ) select owner_id from removed`, [ownerId, provider, ciphertext]);
    if (!removed.rows.length) throw new IntegrationError("The integration changed. Reload its settings.", 409);
  }
  async function removeAbsent(ownerId: string, provider: IntegrationProvider) {
    // Cancel attempts only while absence still holds. A replacement connection and its
    // pending reauthorization are preserved and reported as a conflict instead.
    const { rows } = await deps.query<{ absent: boolean }>(`with expected as (
      select not exists (select 1 from qa_integration_connections where owner_id = $1 and provider = $2) as absent
    ), states as (
      delete from qa_integration_oauth_states where owner_id = $1 and provider = $2
        and exists (select 1 from expected where absent)
    ) select absent from expected`, [ownerId, provider]);
    if (!rows[0]?.absent) throw new IntegrationError("The integration changed. Reload its settings.", 409);
  }
  async function remove(ownerId: string, provider: IntegrationProvider, expectedCredentials?: unknown): Promise<void> {
    if (expectedCredentials !== undefined) {
      const { rows } = await deps.query<{ ciphertext: string }>("select ciphertext from qa_integration_connections where owner_id = $1 and provider = $2", [ownerId, provider]);
      if (!rows[0]) return removeAbsent(ownerId, provider);
      if (JSON.stringify(decrypt(ownerId, provider, rows[0].ciphertext)) !== JSON.stringify(expectedCredentials)) throw new IntegrationError("The integration changed. Reload its settings.", 409);
      return removeCiphertext(ownerId, provider, rows[0].ciphertext);
    }
    await deps.query("with states as (delete from qa_integration_oauth_states where owner_id = $1 and provider = $2) delete from qa_integration_connections where owner_id = $1 and provider = $2", [ownerId, provider]);
  }
  async function reset(ownerId: string, provider: IntegrationProvider): Promise<void> {
    // Local recovery is allowed only while the row is still unreadable. A readable
    // replacement must go through normal revocation and credential CAS instead.
    const { rows } = await deps.query<{ ciphertext: string }>("select ciphertext from qa_integration_connections where owner_id = $1 and provider = $2", [ownerId, provider]);
    if (!rows[0]) return removeAbsent(ownerId, provider);
    try { decrypt(ownerId, provider, rows[0].ciphertext); }
    catch (error) {
      if (!(error instanceof IntegrationError) || error.status !== 409) throw error;
      return removeCiphertext(ownerId, provider, rows[0].ciphertext);
    }
    throw new IntegrationError("The integration changed. Reload its settings.", 409);
  }
  async function beginState(ownerId: string, provider: IntegrationProvider, returnTo = "/settings?tab=integrations", clientId?: string): Promise<string> {
    key();
    if (!Object.hasOwn(returnPaths, returnTo)) throw new IntegrationError("Invalid integration return destination.");
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    await deps.query("delete from qa_integration_oauth_states where (owner_id = $1 and provider = $2) or expires_at <= now()", [ownerId, provider]);
    await deps.query("insert into qa_integration_oauth_states (state_hash, owner_id, provider, verifier, return_to, expires_at, client_id) values ($1, $2, $3, $4, $5, $6, $7)", [hash(state), ownerId, provider, verifier, returnTo, new Date(deps.now() + 10 * 60_000), clientId ?? null]);
    return state;
  }
  function validState(state: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(state)) throw new IntegrationError("Authorization expired or is invalid. Connect again.");
  }
  async function getStateVerifier(ownerId: string, provider: IntegrationProvider, state: string): Promise<string> {
    validState(state);
    const { rows } = await deps.query<{ verifier: string }>("select verifier from qa_integration_oauth_states where state_hash = $1 and owner_id = $2 and provider = $3 and consumed_at is null and expires_at > now()", [hash(state), ownerId, provider]);
    if (!rows[0]) throw new IntegrationError("Authorization expired or was already used. Connect again.");
    return rows[0].verifier;
  }
  async function consumeState(ownerId: string, provider: IntegrationProvider, state: string): Promise<{ verifier: string; returnTo: string; clientId?: string }> {
    validState(state);
    const { rows } = await deps.query<{ verifier: string; return_to: string; client_id: string | null }>("update qa_integration_oauth_states set consumed_at = now() where state_hash = $1 and owner_id = $2 and provider = $3 and consumed_at is null and expires_at > now() returning verifier, return_to, client_id", [hash(state), ownerId, provider]);
    if (!rows[0] || !Object.hasOwn(returnPaths, rows[0].return_to)) throw new IntegrationError("Authorization expired or was already used. Connect again.");
    return { verifier: rows[0].verifier, returnTo: rows[0].return_to, ...(rows[0].client_id && { clientId: rows[0].client_id }) };
  }
  return { get, save, updateConfig, updateCredentials, remove, reset, beginState, consumeState, getStateVerifier };
}

export const integrationStore = createIntegrationStore();
