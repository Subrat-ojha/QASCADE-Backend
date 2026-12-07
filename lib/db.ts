import pg from "pg";

const g = globalThis as typeof globalThis & { __qaPool?: pg.Pool };

export function getPool(): pg.Pool {
  if (!g.__qaPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not configured. Add the Neon Postgres variables to the server environment.");
    g.__qaPool = new pg.Pool({ connectionString, max: 6 });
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
