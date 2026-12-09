import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { describeAccount } from "./credentials";
import { query } from "./db";
import type { RunAccount, RunCredentials } from "./types";

function key() {
  const secret = process.env.CREDENTIALS_KEY || process.env.NEON_AUTH_COOKIE_SECRET;
  if (!secret || secret.length < 16) throw new Error("Set CREDENTIALS_KEY (or NEON_AUTH_COOKIE_SECRET) to store suite test-account credentials.");
  return Buffer.from(hkdfSync("sha256", secret, "qascade", "suite-credentials-v1", 32));
}

const associatedData = (ownerId: string, suiteId: string) => Buffer.from(JSON.stringify([ownerId, suiteId]), "utf8");

export function encryptSuiteCredentials(ownerId: string, suiteId: string, credentials: RunCredentials): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(associatedData(ownerId, suiteId));
  const data = Buffer.concat([cipher.update(JSON.stringify(credentials), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64")).join(".");
}

export function decryptSuiteCredentials(ownerId: string, suiteId: string, ciphertext: string): RunCredentials {
  const parts = ciphertext.split(".");
  if (parts.length !== 3) throw new Error("Stored suite test-account credentials are invalid.");
  const [iv, tag, data] = parts.map((part) => Buffer.from(part, "base64"));
  if (iv.length !== 12 || tag.length !== 16) throw new Error("Stored suite test-account credentials are invalid.");
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAAD(associatedData(ownerId, suiteId));
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8"));
}

export async function loadSuiteCredentials(ownerId: string, suiteId: string): Promise<RunCredentials | null> {
  const result = await query<{ ciphertext: string }>(
    "select ciphertext from qa_suite_credentials where suite_id = $1 and owner_id = $2",
    [suiteId, ownerId],
  );
  return result.rows[0] ? decryptSuiteCredentials(ownerId, suiteId, result.rows[0].ciphertext) : null;
}

export async function getSuiteAccount(ownerId: string, suiteId: string): Promise<RunAccount | null> {
  const credentials = await loadSuiteCredentials(ownerId, suiteId);
  return credentials ? describeAccount(credentials) : null;
}
