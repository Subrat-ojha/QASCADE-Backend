import type { Session } from "./types";

export const benchmark = "field-goods-v1";
const defects = ["limit", "shipping", "stack", "zip", "receipt"];
const critical = ["stack", "receipt"];
const gaps = ["case", "retention", "threshold"];
const areas = ["quantity", "clear", "shipping", "promo", "checkout", "receipt"];

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function measurement(value: unknown) {
  check(value == null || (typeof value === "number" && Number.isFinite(value) && value >= 0), "Expected a non-negative measurement or null");
  return value ?? null;
}

type HumanRun = {
  participant: "junior" | "mid" | "senior";
  id: string;
  findings: string[];
  scenarios: { title: string; executed: boolean }[];
  questions: string[];
  seconds?: number;
  cost?: number;
};

export type Review = {
  benchmark: string;
  id: string;
  participant: HumanRun["participant"] | "qascade";
  status: string;
  seconds: number | null;
  cost: number | null;
  questions: string[];
  identifiedGaps: { gap: string; quote: string }[];
  findings: { report: string | Session["bugs"][number]; match: string; evidence: number | null; impact: number | null }[];
  scenarios: { title: string; executed: boolean; quality: number | null; areas: string[] }[];
};

export function worksheet(run: Session | HumanRun): Review {
  check(run && text(run.id), "Missing run ID");
  const human = "participant" in run;
  if (human) {
    check(["junior", "mid", "senior"].includes(run.participant), "Unknown participant");
    check(Array.isArray(run.findings) && run.findings.every(text) && Array.isArray(run.questions) && run.questions.every(text), "Expected findings and questions as text arrays");
    check(Array.isArray(run.scenarios) && run.scenarios.every(s => text(s.title) && typeof s.executed === "boolean"), "Expected scenarios with title and executed");
  } else {
    check(!run.parentId && ["complete", "stopped", "error"].includes(run.status) && Array.isArray(run.bugs), "Use a finished parent session");
  }
  const cases = human ? run.scenarios : (run.workers?.flatMap(worker => worker.testCases) ?? run.testCases ?? []).map(test => ({
    ...test, executed: test.status === "passed" || test.status === "failed",
  }));
  return {
    benchmark, id: run.id, participant: human ? run.participant : "qascade",
    status: human ? "submitted" : run.status,
    seconds: measurement(human ? run.seconds : undefined), cost: measurement(run.cost),
    questions: human ? run.questions : run.strategy?.questions ?? [],
    identifiedGaps: [],
    findings: (human ? run.findings : run.bugs).map(report => ({ report, match: "", evidence: null, impact: null })),
    scenarios: cases.map(scenario => ({ ...scenario, quality: null, areas: [] })),
  };
}

function fraction(count: number, total: number) {
  return total ? count / total : null;
}

function credit(value: number | null) {
  check(value === 0 || value === 1 || value === 2, "Grade every finding and scenario from 0 to 2");
  return value;
}

export function score(review: Review) {
  check(review?.benchmark === benchmark && text(review.id) && ["qascade", "junior", "mid", "senior"].includes(review.participant), "Invalid benchmark worksheet");
  check(Array.isArray(review.findings) && Array.isArray(review.scenarios) && Array.isArray(review.identifiedGaps), "Incomplete worksheet");
  const found = new Set<string>();
  let evidence = 0, impact = 0, duplicates = 0, quality = 0, executed = 0;
  for (const finding of review.findings) {
    const { match } = finding;
    check(match === "none" || defects.includes(match), "Assign every report a defect ID or none");
    if (match !== "none") {
      if (found.has(match)) duplicates++;
      found.add(match);
    }
    evidence += credit(finding.evidence);
    impact += credit(finding.impact);
  }
  const covered = new Set<string>();
  for (const scenario of review.scenarios) {
    check(typeof scenario.executed === "boolean" && Array.isArray(scenario.areas), "Invalid scenario");
    quality += credit(scenario.quality);
    if (scenario.executed) executed++;
    for (const area of scenario.areas) {
      check(scenario.executed && areas.includes(area), "Only executed scenarios may cover known areas");
      covered.add(area);
    }
  }
  const identified = new Set<string>();
  for (const { gap, quote } of review.identifiedGaps) {
    check(gaps.includes(gap) && text(quote), "Each known gap needs a supporting quote");
    identified.add(gap);
  }
  const reports = review.findings.length, scenarios = review.scenarios.length;
  const missedCritical = critical.filter(id => !found.has(id));
  return {
    benchmark, id: review.id, participant: review.participant, status: review.status,
    reports, duplicates, unmatched: reports - found.size - duplicates, detected: [...found], missed: defects.filter(id => !found.has(id)),
    recall: fraction(found.size, defects.length), precision: fraction(found.size, reports),
    criticalRecall: fraction(critical.length - missedCritical.length, critical.length), missedCritical,
    gapRecall: fraction(identified.size, gaps.length), missedGaps: gaps.filter(id => !identified.has(id)),
    scenarios, executed, coverage: fraction(covered.size, areas.length), uncovered: areas.filter(id => !covered.has(id)),
    scenarioQuality: fraction(quality, 2 * scenarios), businessImpact: fraction(impact, 2 * reports), evidence: fraction(evidence, 2 * reports),
    seconds: measurement(review.seconds), costUSD: measurement(review.cost),
  };
}
