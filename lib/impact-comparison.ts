import type { ConnectedImpact, ImpactComparison, ImpactEvidence } from "./impact-types";
import type { Session, TestCase } from "./types";

function observations(session: Session | null, id: string): { status: string; links: ImpactEvidence[] } {
  if (!session) return { status: "not_run", links: [] };
  const cases: { test: TestCase; workerId: string }[] = session.workers
    ? session.workers.flatMap((worker) => worker.testCases.map((test) => ({ test, workerId: worker.id })))
    : (session.testCases ?? []).map((test) => ({ test, workerId: session.id }));
  const matches = cases.filter(({ test }) => test.id === id || new RegExp(`^\\[?${id}\\]?(?:\\s|$)`).test(test.title));
  if (!matches.length) return { status: "not_recorded", links: [] };
  // Duplicate assignments must never let one pass conceal a failure or blocker.
  const states = matches.map(({ test }) => test.status);
  const status = states.includes("failed") ? "failed" : states.includes("running") || states.includes("pending") ? "pending" : states.includes("blocked") ? "blocked" : states.every((state) => state === "passed") ? "passed" : states.every((state) => state === "not_applicable") ? "not_applicable" : "inconclusive";
  return { status, links: matches.map(({ test, workerId }) => ({ sessionId: session.id, workerId, caseId: test.id })) };
}

/** Compares observed outcomes only; no visual-diff or causal inference is made. */
export function compareImpactRuns(impact: ConnectedImpact, base: Session | null, head: Session | null): ImpactComparison {
  const selected = new Set(impact.selectedIds ?? impact.tests.map((test) => test.id));
  return {
    status: !base || !head || base.status === "running" || head.status === "running" ? "waiting" : "complete",
    rows: impact.tests.filter((test) => selected.has(test.id)).map((test) => {
      const before = observations(base, test.id);
      const after = observations(head, test.id);
      const known = [before.status, after.status].every((status) => status === "passed" || status === "failed");
      const change = !known ? "inconclusive" : before.status === after.status ? "unchanged" : after.status === "failed" ? "regression" : "resolved";
      return { testId: test.id, title: test.title, base: before.status, head: after.status, change, baseCaseLinks: before.links, headCaseLinks: after.links };
    }),
  };
}
