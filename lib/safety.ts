import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE_TARGETS === "true";
const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; ok: boolean; reason?: string }>();

const BLOCKED_HOSTS = [
  /^localhost$/i,
  /\.localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^metadata\.google\.internal$/i,
  /^instance-data$/i,
];

export type TargetCheck = { ok: true; url: URL } | { ok: false; reason: string };

function privateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const [a, b, c] = address.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    const value = address.toLowerCase();
    if (value === "::" || value === "::1") return true;
    if (value.startsWith("fc") || value.startsWith("fd")) return true;
    if (value.startsWith("fe8") || value.startsWith("fe9") || value.startsWith("fea") || value.startsWith("feb")) return true;
    if (value.startsWith("ff")) return true;
    if (value.startsWith("2001:db8")) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(value);
    if (mapped) return privateAddress(mapped[1]);
    return false;
  }
  return true;
}

function cacheResult(host: string, ok: boolean, reason?: string) {
  cache.set(host, { at: Date.now(), ok, ...(reason ? { reason } : {}) });
}

async function checkHostname(raw: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (ALLOW_PRIVATE) return { ok: true };
  const host = raw.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return { ok: false, reason: "the host is empty" };
  if (BLOCKED_HOSTS.some((pattern) => pattern.test(host))) return { ok: false, reason: "local and internal hostnames are not allowed" };
  if (isIP(host)) return privateAddress(host) ? { ok: false, reason: "private or reserved IP addresses are not allowed" } : { ok: true };

  const cached = cache.get(host);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.ok ? { ok: true } : { ok: false, reason: cached.reason ?? "the host is not allowed" };
  try {
    const records = await lookup(host, { all: true, verbatim: true });
    if (!records.length) {
      cacheResult(host, false, "the host did not resolve");
      return { ok: false, reason: "the host did not resolve" };
    }
    const blocked = records.find((record) => privateAddress(record.address));
    if (blocked) {
      cacheResult(host, false, "the host resolves to a private or reserved address");
      return { ok: false, reason: "the host resolves to a private or reserved address" };
    }
    cacheResult(host, true);
    return { ok: true };
  } catch {
    cacheResult(host, false, "the host could not be resolved");
    return { ok: false, reason: "the host could not be resolved" };
  }
}

export async function checkTargetUrl(raw: string): Promise<TargetCheck> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "not a valid URL" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, reason: "only HTTP and HTTPS targets are allowed" };
  if (url.username || url.password) return { ok: false, reason: "URLs with embedded credentials are not allowed" };
  const host = await checkHostname(url.hostname);
  return host.ok ? { ok: true, url } : { ok: false, reason: host.reason };
}

/** Guards page loads, redirects, subresources and WebSocket destinations. */
export async function isSafeRequestUrl(raw: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol === "data:" || url.protocol === "blob:" || url.protocol === "about:") return true;
  if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "ws:" || url.protocol === "wss:") {
    return (await checkHostname(url.hostname)).ok;
  }
  return false;
}
