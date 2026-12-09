import { randomUUID } from "node:crypto";
import type { Session, WorkerSummary } from "./types";

/** Execute the approved assertions, not a second model's potentially different plan. */
export function planApprovedWorkers(plan: NonNullable<Session["executionPlan"]>, maxWorkers: number, suppliedAccount: boolean): WorkerSummary[] {
  const { tests: cases } = plan;
  if (!cases.length || cases.length > 40 || new Set(cases.map((test) => test.id)).size !== cases.length || cases.some((test) => !/^[a-zA-Z0-9_-]{1,80}$/.test(test.id) || !test.title.trim() || test.title.length > 500)) throw new Error("The approved case plan is invalid.");
  const label = plan.kind === "change-impact" ? "Change verification" : plan.kind === "scenario-discovery" ? "Scenario validation" : "Regression verification";
  // A supplied account has one owning worker, avoiding shared-account mutations.
  const limit = Number.isFinite(maxWorkers) ? Math.max(1, Math.min(8, Math.floor(maxWorkers))) : 1;
  const count = suppliedAccount ? 1 : Math.min(limit, Math.ceil(cases.length / 12));
  const size = Math.ceil(cases.length / count);
  const workers: WorkerSummary[] = [];
  for (let index = 0; index < cases.length; index += size) {
    const assigned = cases.slice(index, index + size);
    workers.push({
      id: randomUUID().replaceAll("-", ""), name: `${label} ${workers.length + 1}`, status: "queued", bugs: 0,
      scope: `Execute only approved assertions ${assigned.map((test) => test.id).join(", ")}. Keep each case ID and assertion unchanged. This partition owns these checks exclusively; do not repeat other partitions except minimum shared navigation/setup. Verify applicability from the real page; missing prerequisites are blocked, not passed. Use isolated accounts and synthetic data; no destructive actions.`,
      testCases: assigned.map((test) => ({ id: test.id, title: `[${test.id}] ${test.title}`, status: "pending" })),
    });
  }
  return workers;
}
