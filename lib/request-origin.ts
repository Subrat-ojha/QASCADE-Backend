/**
 * Browser requests may arrive at the container with an internal URL origin
 * (for example http://localhost:3000) while the browser uses the published
 * origin from APP_URL (for example http://localhost:3211). Trust both the
 * request origin and the configured public application origin.
 */
export function isSameOriginRequest(request: Request, env: NodeJS.ProcessEnv = process.env): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const trusted = new Set<string>([new URL(request.url).origin]);
  if (env.APP_URL) {
    try {
      const app = new URL(env.APP_URL);
      if (["http:", "https:"].includes(app.protocol) && !app.username && !app.password) trusted.add(app.origin);
    } catch { /* An invalid APP_URL does not widen the trusted set. */ }
  }
  return trusted.has(origin);
}
