import { randomBytes } from "node:crypto";
import { MAX_SUITE_CASES, type RegressionCase, type RegressionSuite, type SuiteExecution, type SuiteResult, type SuiteCaseResult } from "./suite-types";
import type { RunOptions, Session } from "./types";

export class SuiteError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SuiteError("Request must be an object.");
  return value as Record<string, unknown>;
}
function text(value: unknown, name: string, max: number, required = false): string {
  if (value === undefined && !required) return "";
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) throw new SuiteError(`${name} must be ${required ? "nonempty " : ""}text of at most ${max} characters.`);
  return value.trim();
}
function strings(value: unknown, name: string, maxCount: number, maxLength: number): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxCount) throw new SuiteError(`${name} must be an array of at most ${maxCount} strings.`);
  return value.map((item) => text(item, name, maxLength, true));
}
export function revision(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new SuiteError("Supply the current suite revision.");
  return value;
}
export function suiteTarget(value: unknown): string {
  const input = text(value, "Target URL", 2000, true);
  let url: URL;
  try { url = new URL(input); } catch { throw new SuiteError("Enter a complete HTTP(S) target URL."); }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new SuiteError("Enter an HTTP(S) target URL without credentials.");
  return url.href;
}
export function suiteOptions(value: unknown): RunOptions {
  if (value === undefined) return {};
  const input = record(value);
  const options: RunOptions = {};
  const bounds = { maxWorkers: 8, concurrency: 8, maxSteps: 500 };
  for (const [key, item] of Object.entries(input)) {
    if (!Object.hasOwn(bounds, key)) throw new SuiteError("Unknown run option.");
    const name = key as keyof RunOptions;
    if (typeof item !== "number" || !Number.isInteger(item) || item < 1 || item > bounds[name]) throw new SuiteError(`${name} must be an integer from 1 to ${bounds[name]}.`);
    options[name] = item;
  }
  return options;
}
export function normalizeCases(value: unknown, previous: RegressionCase[] = []): RegressionCase[] {
  if (!Array.isArray(value) || value.length > MAX_SUITE_CASES) throw new SuiteError(`A suite can contain at most ${MAX_SUITE_CASES} cases.`);
  const seen = new Set<string>();
  return value.map((item) => {
    const input = record(item);
    const prior = previous.find((entry) => entry.id === input.id);
    if (input.id !== undefined && (typeof input.id !== "string" || !/^RS-[a-f0-9]{12}$/.test(input.id))) throw new SuiteError("Case IDs must use RS- followed by 12 lowercase hexadecimal characters.");
    const id = prior?.id ?? (input.id as string | undefined) ?? `RS-${randomBytes(6).toString("hex")}`;
    if (seen.has(id)) throw new SuiteError("Case IDs must be unique.");
    seen.add(id);
    if (input.source !== undefined && !prior?.source) throw new SuiteError("Case provenance can only be added by importing run history.");
    if (input.discoverySource !== undefined && !prior?.discoverySource) throw new SuiteError("Discovery provenance can only be added by promoting discovery candidates.");
    if (typeof input.enabled !== "boolean") throw new SuiteError("Choose whether each case is reviewed and enabled.");
    const steps = strings(input.steps, "Steps", 100, 2000);
    if (input.enabled && !steps.length) throw new SuiteError("Enabled cases need at least one repeatable action step.");
    return {
      id, title: text(input.title, "Case title", 500, true),
      preconditions: text(input.preconditions, "Preconditions", 10000),
      steps,
      expectedResult: text(input.expectedResult, "Expected result", 10000, input.enabled),
      tags: strings(input.tags, "Case tags", 30, 100), enabled: input.enabled,
      ...(prior?.source && { source: prior.source }),
      ...(prior?.discoverySource && { discoverySource: prior.discoverySource }),
    };
  });
}
export function normalizeSuite(input: Record<string, unknown>, previous: RegressionSuite | null, id: string): RegressionSuite {
  if (previous && revision(input.revision) !== previous.revision) throw new SuiteError("The suite changed. Reload before saving.", 409);
  const now = Date.now();
  const target = input.targetUrl ?? previous?.targetUrl ?? "";
  return {
    id, name: text(input.name ?? previous?.name, "Suite name", 200, true),
    description: text(input.description ?? previous?.description, "Description", 10000),
    targetUrl: typeof target === "string" && !target.trim() ? "" : suiteTarget(target),
    tags: strings(input.tags ?? previous?.tags, "Suite tags", 30, 100),
    options: suiteOptions(input.options ?? previous?.options),
    cases: input.cases === undefined && previous ? previous.cases : normalizeCases(input.cases === undefined ? [] : input.cases, previous?.cases),
    fixtures: previous?.fixtures ?? [], revision: (previous?.revision ?? 0) + 1,
    createdAt: previous?.createdAt ?? now, updatedAt: now, archived: previous?.archived ?? false,
  };
}
const sourceKey = (source: { sessionId: string; workerId: string; caseId: string }) => JSON.stringify([source.sessionId, source.workerId, source.caseId]);
export function importedCases(suite: RegressionSuite, session: Session, selected: unknown): { cases: RegressionCase[]; imported: number; skipped: number } {
  if (session.parentId) throw new SuiteError("Import a parent run, not a worker.");
  const available = session.workers !== undefined
    ? session.workers.flatMap((worker) => worker.testCases.map((test) => ({ workerId: worker.id, test })))
    : (session.testCases ?? []).map((test) => ({ workerId: session.id, test }));
  if (!available.length) throw new SuiteError("This run has no tracked test cases to import.");
  let candidates = available;
  if (selected !== undefined) {
    if (!Array.isArray(selected) || !selected.length) throw new SuiteError("Choose at least one tracked case to import.");
    const keys = new Set<string>();
    candidates = selected.map((item) => {
      const entry = record(item);
      if (typeof entry.workerId !== "string" || typeof entry.caseId !== "string") throw new SuiteError("Import selections need workerId and caseId.");
      const key = JSON.stringify([entry.workerId, entry.caseId]);
      if (keys.has(key)) throw new SuiteError("Import selections must be unique.");
      keys.add(key);
      const found = available.find(({ workerId, test }) => workerId === entry.workerId && test.id === entry.caseId);
      if (!found) throw new SuiteError("The selected historical case was not recorded in this run.");
      return found;
    });
  }
  const known = new Set(suite.cases.flatMap((item) => item.source ? [sourceKey(item.source)] : []));
  const additions: RegressionCase[] = [];
  let skipped = 0;
  for (const { workerId, test } of candidates) {
    const source = { sessionId: session.id, workerId, caseId: test.id, title: test.title, notes: test.notes ?? "" };
    const key = sourceKey(source);
    if (known.has(key)) { skipped++; continue; }
    known.add(key);
    const title = test.title.trim();
    if (title.length > 500) throw new SuiteError("A historical assertion exceeds the 500-character title limit and cannot be imported without rewriting it.");
    if (!title) throw new SuiteError("A historical case has no assertion title and cannot be imported.");
    additions.push({ id: `RS-${randomBytes(6).toString("hex")}`, title, preconditions: "", steps: [], expectedResult: test.title, tags: [], enabled: false, source });
  }
  if (suite.cases.length + additions.length > MAX_SUITE_CASES) throw new SuiteError(`Import would exceed the ${MAX_SUITE_CASES}-case limit. Choose fewer cases.`);
  return { cases: [...suite.cases, ...additions], imported: additions.length, skipped };
}
export function selectedCases(suite: RegressionSuite, value: unknown): RegressionCase[] {
  const enabled = suite.cases.filter((item) => item.enabled);
  if (value === undefined) {
    if (!enabled.length) throw new SuiteError("Review and enable at least one case before running.");
    return enabled;
  }
  if (!Array.isArray(value) || !value.length || value.some((id) => typeof id !== "string") || new Set(value).size !== value.length) throw new SuiteError("Choose distinct enabled case IDs.");
  return value.map((id) => {
    const item = enabled.find((test) => test.id === id);
    if (!item) throw new SuiteError("A selected case is disabled or unknown.");
    return item;
  });
}
export function aggregateSuiteResult(execution: SuiteExecution, session: Session | null): SuiteResult {
  const cases: SuiteCaseResult[] = execution.snapshot.cases.map((definition) => {
    const observations = (session?.workers ?? []).flatMap((worker) => worker.testCases.filter((item) => item.id === definition.id).map((item) => ({ worker, item })));
    const statuses = observations.map(({ item }) => item.status);
    const status: SuiteCaseResult["status"] = statuses.includes("failed") ? "failed"
      : statuses.includes("blocked") ? "blocked"
      : statuses.includes("pending") ? "pending"
      : statuses.includes("running") ? "running"
      : statuses.length && statuses.every((value) => value === "passed") ? "passed"
      : statuses.length ? "inconclusive" : "not_recorded";
    return { id: definition.id, title: definition.title, status,
      notes: observations.flatMap(({ item }) => item.notes ? [item.notes] : []),
      evidence: observations.map(({ worker, item }) => ({ sessionId: session!.id, workerId: worker.id, caseId: item.id, bugIds: item.bugIds ?? [], visualCheckpoint: item.visualCheckpoint })),
    };
  });
  const passed = cases.filter((item) => item.status === "passed").length;
  const failed = cases.filter((item) => item.status === "failed").length;
  const blocked = cases.filter((item) => item.status === "blocked").length;
  const unverified = cases.length - passed - failed - blocked;
  const status = failed ? "failed" : session?.status === "running" || execution.status === "starting" ? "running" : blocked ? "blocked" : unverified || !cases.length || !session || session.status !== "complete" ? "incomplete" : "passed";
  return { status, cases, passed, failed, blocked, unverified };
}
export function retryCases(execution: SuiteExecution): RegressionCase[] {
  if (!execution.result || ["starting", "running"].includes(execution.status)) throw new SuiteError("Wait for the original execution to finish before retrying.", 409);
  const retryIds = new Set(execution.result.cases.filter((item) => item.status === "failed" || item.status === "blocked").map((item) => item.id));
  const cases = execution.snapshot.cases.filter((item) => retryIds.has(item.id));
  if (!cases.length) throw new SuiteError("This execution has no failed or blocked cases to retry.");
  return cases;
}
export function suitePrompt(execution: SuiteExecution): string {
  const definitions = execution.snapshot.cases.map(({ id, title, preconditions, steps, expectedResult }) => ({ id, title, preconditions, steps, expectedResult }));
  const contract = JSON.stringify({ name: execution.snapshot.name, scope: execution.snapshot.description, definitions });
  if (contract.length > 100_000) throw new SuiteError("The selected assertion context exceeds 100,000 characters. Select a smaller subset; no assertions were truncated.");
  return `${execution.targetUrl}\nExecute only this approved regression contract. Preserve the exact case IDs, setup, ordered actions and expected outcomes. Do not replan, rewrite, add, or replace tests. Record fresh observed outcomes using the exact IDs; unavailable prerequisites are blocked, never passed. Record each pass or failure individually while its final state is visible and stable, before navigating away: record_test captures the viewport for visual regression. Never perform purchases, destructive actions, credential changes or unauthorized mutations. Historical source observations are deliberately not supplied: they are not evidence for this execution.\nReviewed suite contract (JSON):\n${contract}`;
}
