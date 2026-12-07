import { getSessionUser, type AuthUser } from "./server";

export async function requireUser(): Promise<AuthUser | null> {
  return getSessionUser();
}

export function unauthorized() {
  return Response.json({ error: "Sign in to continue." }, { status: 401 });
}
