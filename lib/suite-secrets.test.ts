import assert from "node:assert/strict";
import test from "node:test";
import type pg from "pg";
import { decryptSuiteCredentials, encryptSuiteCredentials, getSuiteAccount, loadSuiteCredentials } from "./suite-secrets";

const credentials = { username: "suite-tester", password: "private-suite-password", loginUrl: "https://app.example/login", notes: "private account notes" };

test("suite credentials use randomized authenticated ciphertext bound to both owner and suite", () => {
  const previous = process.env.CREDENTIALS_KEY;
  process.env.CREDENTIALS_KEY = "isolated-suite-encryption-key-for-tests";
  try {
    const ciphertext = encryptSuiteCredentials("alice", "suite-one", credentials);
    assert.notEqual(ciphertext, encryptSuiteCredentials("alice", "suite-one", credentials));
    for (const secret of [credentials.password, credentials.username, credentials.notes]) assert.ok(!ciphertext.includes(secret));
    assert.deepEqual(decryptSuiteCredentials("alice", "suite-one", ciphertext), credentials);
    assert.throws(() => decryptSuiteCredentials("bob", "suite-one", ciphertext));
    assert.throws(() => decryptSuiteCredentials("alice", "suite-two", ciphertext));
    // AAD uses a structured tuple, not ambiguous concatenation.
    assert.throws(() => decryptSuiteCredentials("alice:suite", "one", encryptSuiteCredentials("alice", "suite:one", credentials)));
    for (let index = 0; index < 3; index++) {
      const parts = ciphertext.split(".");
      const bytes = Buffer.from(parts[index], "base64");
      bytes[0] ^= 1;
      parts[index] = bytes.toString("base64");
      assert.throws(() => decryptSuiteCredentials("alice", "suite-one", parts.join(".")));
    }
    assert.throws(() => decryptSuiteCredentials("alice", "suite-one", "invalid"));
    process.env.CREDENTIALS_KEY = "different-isolated-encryption-key";
    assert.throws(() => decryptSuiteCredentials("alice", "suite-one", ciphertext));
  } finally {
    if (previous === undefined) delete process.env.CREDENTIALS_KEY;
    else process.env.CREDENTIALS_KEY = previous;
  }
});

test("credential lookup isolates owners and exposes only a password-free account description", async () => {
  const runtime = globalThis as typeof globalThis & { __qaPool?: pg.Pool };
  const previousPool = runtime.__qaPool;
  const previousKey = process.env.CREDENTIALS_KEY;
  process.env.CREDENTIALS_KEY = "isolated-suite-encryption-key-for-tests";
  const ciphertext = encryptSuiteCredentials("alice", "suite-one", credentials);
  runtime.__qaPool = {
    query: async (_sql: string, values: unknown[]) => {
      const rows = values[0] === "suite-one" && values[1] === "alice" ? [{ ciphertext }] : [];
      return { rows, rowCount: rows.length };
    },
  } as unknown as pg.Pool;
  try {
    assert.equal(await loadSuiteCredentials("bob", "suite-one"), null);
    assert.equal(await loadSuiteCredentials("alice", "suite-two"), null);
    assert.deepEqual(await loadSuiteCredentials("alice", "suite-one"), credentials);
    const account = await getSuiteAccount("alice", "suite-one");
    assert.deepEqual(account, { username: credentials.username, loginUrl: credentials.loginUrl, hasNotes: true });
    assert.ok(!JSON.stringify(account).includes(credentials.password));
    assert.ok(!JSON.stringify(account).includes(credentials.notes));
  } finally {
    runtime.__qaPool = previousPool;
    if (previousKey === undefined) delete process.env.CREDENTIALS_KEY;
    else process.env.CREDENTIALS_KEY = previousKey;
  }
});

test("suite encryption requires a strong configured secret and supports the existing auth-secret fallback", () => {
  const previousKey = process.env.CREDENTIALS_KEY;
  const previousAuth = process.env.NEON_AUTH_COOKIE_SECRET;
  try {
    delete process.env.CREDENTIALS_KEY;
    delete process.env.NEON_AUTH_COOKIE_SECRET;
    assert.throws(() => encryptSuiteCredentials("alice", "suite", credentials), /CREDENTIALS_KEY/);
    process.env.CREDENTIALS_KEY = "short";
    assert.throws(() => encryptSuiteCredentials("alice", "suite", credentials), /CREDENTIALS_KEY/);
    delete process.env.CREDENTIALS_KEY;
    process.env.NEON_AUTH_COOKIE_SECRET = "isolated-auth-secret-fallback-key";
    const encrypted = encryptSuiteCredentials("alice", "suite", credentials);
    assert.deepEqual(decryptSuiteCredentials("alice", "suite", encrypted), credentials);
  } finally {
    if (previousKey === undefined) delete process.env.CREDENTIALS_KEY;
    else process.env.CREDENTIALS_KEY = previousKey;
    if (previousAuth === undefined) delete process.env.NEON_AUTH_COOKIE_SECRET;
    else process.env.NEON_AUTH_COOKIE_SECRET = previousAuth;
  }
});
