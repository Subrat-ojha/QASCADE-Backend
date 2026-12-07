import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { query } from "./db";
import type { RunAccount, RunCredentials } from "./types";

/** Placeholder the agent types instead of the password; tools substitute the real value. */
export const PASSWORD_PLACEHOLDER = "{{QA_PASSWORD}}";

const LIMITS = { username: 200, password: 200, loginUrl: 2000, notes: 1000 };

function key() {
  const secret = process.env.CREDENTIALS_KEY || process.env.NEON_AUTH_COOKIE_SECRET;
  if (!secret || secret.length < 16) throw new Error("Set CREDENTIALS_KEY (or NEON_AUTH_COOKIE_SECRET) to store test-account credentials.");
  return Buffer.from(hkdfSync("sha256", secret, "qascade", "run-credentials-v1", 32));
}

/** Throws a user-readable error when the server cannot encrypt credentials. */
export function assertCredentialsKey() {
  key();
}

function encrypt(value: RunCredentials) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64")).join(".");
}

function decrypt(text: string): RunCredentials {
  const [iv, tag, data] = text.split(".").map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8"));
}

/** Validates untrusted input. Returns null when no account was supplied. */
export function parseCredentials(input: unknown): RunCredentials | null {
  if (input === undefined || input === null || input === "") return null;
  if (typeof input !== "object" || Array.isArray(input)) throw new Error("Test account details must be an object.");
  const record = input as Record<string, unknown>;
  const text = (name: keyof typeof LIMITS, required: boolean) => {
    const value = record[name];
    if (value === undefined || value === null || value === "") {
      if (required) throw new Error(`Enter the test account ${name === "username" ? "username or email" : name}.`);
      return undefined;
    }
    if (typeof value !== "string") throw new Error(`Test account ${name} must be text.`);
    const trimmed = name === "password" ? value : value.trim();
    if (!trimmed) {
      if (required) throw new Error(`Enter the test account ${name}.`);
      return undefined;
    }
    if (trimmed.length > LIMITS[name]) throw new Error(`Test account ${name} is too long.`);
    return trimmed;
  };
  const username = text("username", true)!;
  const password = text("password", true)!;
  const loginUrl = text("loginUrl", false);
  const notes = text("notes", false);
  if (loginUrl) {
    let url: URL;
    try { url = new URL(loginUrl); } catch { throw new Error("The login page must be a full URL, for example https://app.example.com/login."); }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("The login page must be an http or https URL.");
  }
  return { username, password, ...(loginUrl && { loginUrl }), ...(notes && { notes }) };
}

export const describeAccount = (credentials: RunCredentials): RunAccount => ({
  username: credentials.username,
  ...(credentials.loginUrl && { loginUrl: credentials.loginUrl }),
  ...(credentials.notes && { hasNotes: true }),
});

export async function saveRunCredentials(sessionId: string, ownerId: string, credentials: RunCredentials) {
  await query(
    `insert into qa_run_credentials (session_id, owner_id, ciphertext) values ($1, $2, $3)
     on conflict (session_id) do update set ciphertext = excluded.ciphertext`,
    [sessionId, ownerId, encrypt(credentials)],
  );
}

export async function loadRunCredentials(sessionId: string): Promise<RunCredentials | null> {
  const result = await query<{ ciphertext: string }>(`select ciphertext from qa_run_credentials where session_id = $1`, [sessionId]);
  return result.rows[0] ? decrypt(result.rows[0].ciphertext) : null;
}

export async function deleteRunCredentials(sessionId: string) {
  await query(`delete from qa_run_credentials where session_id = $1`, [sessionId]);
}

/** Masks the password in any text that leaves the tool layer (model input, events, reports). */
export function makeRedactor(credentials: RunCredentials | null) {
  // Very short passwords would mask ordinary text; they are still never shown to the model by the tools.
  const secret = credentials && credentials.password.length >= 4 ? credentials.password : null;
  return (text: string) => (secret ? text.split(secret).join(PASSWORD_PLACEHOLDER) : text);
}
