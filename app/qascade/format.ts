import type { CaseCounts, Session, TestCase } from "@/lib/types";
export { findingKey } from "@/lib/finding-id";

export function targetUrl(prompt: string): string | null {
  const match = prompt.match(/https?:\/\/[^\s<>"`]+/i);
  if (!match) return null;
  try { return new URL(match[0].replace(/[),.;\]]+$/, "")).href; } catch { return null; }
}

export function targetLabel(prompt: string) {
  const url = targetUrl(prompt);
  return url ? new URL(url).host : "Custom testing brief";
}

export function runTitle(prompt: string) {
  const host = targetLabel(prompt);
  return host === "Custom testing brief" ? prompt.split("\n").find((line) => line.trim())?.slice(0, 100) || host : host;
}

export function formatDate(value: number) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(value);
}

const clockFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function formatClock(value: number) {
  return clockFormat.format(value);
}

export function relativeTime(value: number) {
  const seconds = Math.max(0, Math.floor((Date.now() - value) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(value);
}

export function formatDuration(seconds: number) {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  return `${minutes}:${String(Math.floor(Math.max(0, seconds)) % 60).padStart(2, "0")}`;
}

export function runHref(id: string) {
  return `/exploration/live?session=${encodeURIComponent(id)}`;
}

export function findingHref(runId: string, id: number) {
  return `/bugs/${encodeURIComponent(runId)}/${id}`;
}

export function artifactUrl(sessionId: string, name: string) {
  return `/api/sessions/${encodeURIComponent(sessionId)}/files/${encodeURIComponent(name)}`;
}

export type CaseRow = TestCase & { workerId: string; workerName: string; runId: string };
export function caseRows(session: Session): CaseRow[] {
  if (session.workers) return session.workers.flatMap((worker) => worker.testCases.map((test) => ({ ...test, workerId: worker.id, workerName: worker.name, runId: session.id })));
  return (session.testCases ?? []).map((test) => ({ ...test, workerId: session.id, workerName: session.workerName ?? "Recorded worker", runId: session.id }));
}

export function countCases(session: Session): CaseCounts | undefined {
  if (!session.workers && !session.testCases) return undefined;
  const counts: CaseCounts = { total: 0, pending: 0, running: 0, passed: 0, failed: 0, blocked: 0, not_applicable: 0 };
  const groups = session.workers ? session.workers.map((worker) => worker.testCases) : [session.testCases ?? []];
  for (const tests of groups) for (const test of tests) { counts.total++; counts[test.status]++; }
  return counts;
}

/** US dollars for a cost estimate: two decimals, four below one cent (runs on small models often cost fractions of a cent), "<$0.0001" below that. */
export function formatCost(value: number) {
  if (value > 0 && value < 0.0001) return "<$0.0001";
  const digits = value > 0 && value < 0.01 ? 4 : 2;
  return `$${value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** Response-only run usage and cost shown once a run ends. */
export function runCostParts(session: Pick<Session, "runUsage" | "cost" | "workers">) {
  const usage = session.runUsage;
  const agents = session.workers?.length ?? 0;
  return { usage, cost: session.cost, perAgent: session.cost !== undefined && agents > 1 ? session.cost / agents : undefined };
}

/** Compact token count, e.g. 950, 12.4K, 4.1M. */
export function formatTokens(value: number) {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}
