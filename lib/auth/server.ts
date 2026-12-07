import { createNeonAuth } from "@neon/auth/next/server";

export type AuthUser = { id: string; email?: string; name?: string | null };

type NeonAuth = ReturnType<typeof createNeonAuth>;
const g = globalThis as typeof globalThis & { __qaAuth?: NeonAuth };

export function getAuth(): NeonAuth {
  if (!g.__qaAuth) {
    const baseUrl = process.env.NEON_AUTH_BASE_URL;
    const secret = process.env.NEON_AUTH_COOKIE_SECRET;
    if (!baseUrl || !secret) throw new Error("Neon Auth is not configured. Set NEON_AUTH_BASE_URL and NEON_AUTH_COOKIE_SECRET.");
    g.__qaAuth = createNeonAuth({ baseUrl, cookies: { secret } });
  }
  return g.__qaAuth;
}

export async function getSessionUser(): Promise<AuthUser | null> {
  try {
    const { data } = await getAuth().getSession();
    const user = data?.user as AuthUser | undefined;
    return user?.id ? user : null;
  } catch {
    return null;
  }
}
