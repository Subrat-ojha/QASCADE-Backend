import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Environment may already be injected by Docker or the host.
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set. Add the Neon variables to .env.local first.");
  process.exit(1);
}

const schema = await readFile(path.join(process.cwd(), "db", "schema.sql"), "utf8");
const client = new pg.Client({ connectionString });
await client.connect();
try {
  await client.query("begin");
  await client.query(schema);
  await client.query("commit");
  console.log("Database schema applied.");
} catch (error) {
  await client.query("rollback").catch(() => {});
  throw error;
} finally {
  await client.end();
}
