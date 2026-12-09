import pg from "pg";

const g = globalThis as typeof globalThis & { __qaPool?: pg.Pool };

export function getPool(): pg.Pool {
  if (!g.__qaPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not configured. Add the Neon Postgres variables to the server environment.");
    const pool = new pg.Pool({
      connectionString,
      max: 6,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
      keepAlive: true,
    });
    // Neon poolers can close idle clients. Without this handler, pg emits an
    // unhandled 'error' event and the worker process crashes.
    pool.on("error", (error) => {
      console.error("Unexpected idle PostgreSQL client error:", error.message);
    });
    // The pool listens only while a client is idle; a reset that lands while a client
    // is being removed or used would still be unhandled. Every client keeps its own listener;
    // the pool still discards the broken client and an active query still rejects.
    pool.on("connect", (client) => {
      client.on("error", (error) => {
        console.error("PostgreSQL client error:", error.message);
      });
    });
    g.__qaPool = pool;
  }
  return g.__qaPool;
}

export type QueryRows<T> = { rows: T[]; rowCount: number | null };

export async function query<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<QueryRows<T>> {
  const result = await getPool().query(text, values);
  return result as unknown as QueryRows<T>;
}

export async function closePool() {
  if (!g.__qaPool) return;
  const pool = g.__qaPool;
  g.__qaPool = undefined;
  await pool.end();
}
