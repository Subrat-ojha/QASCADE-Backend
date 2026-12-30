import type { ImpactSummary } from "./impact-types";
import type { KnowledgeSummary } from "./knowledge-model";
import type { SuiteSummary } from "./suite-types";
import type { SessionSummary } from "./types";
import { targetUrls } from "./targets";

type Application = {
  runs: SessionSummary[];
  suites: SuiteSummary[];
  changes: ImpactSummary[];
  knowledge: KnowledgeSummary[];
};

export function applicationIndex(runs: SessionSummary[], suites: SuiteSummary[], changes: ImpactSummary[], knowledge: KnowledgeSummary[]) {
  const apps = new Map<string, Application>();
  function group(url: string) {
    if (!URL.canParse(url)) return;
    const { origin, protocol, username, password } = new URL(url);
    if (!["http:", "https:"].includes(protocol) || username || password) return;
    let app = apps.get(origin);
    if (!app) {
      app = { runs: [], suites: [], changes: [], knowledge: [] };
      apps.set(origin, app);
    }
    return app;
  }
  // The composer puts the selected target first. Other links can be reference material.
  for (const run of runs) {
    const firstLine = run.prompt.split("\n", 1)[0];
    const target = targetUrls(firstLine)[0] ?? (firstLine !== run.prompt ? targetUrls(run.prompt)[0] : undefined);
    if (target) group(target)?.runs.push(run);
  }
  for (const suite of suites) if (!suite.archived) group(suite.targetUrl)?.suites.push(suite);
  for (const change of changes) for (const url of change.origins) group(url)?.changes.push(change);
  for (const kb of knowledge) group(kb.appUrl)?.knowledge.push(kb);
  return apps;
}

export function regressionOutcome(run: SessionSummary) {
  const counts = run.caseCounts;
  if (run.status === "running") return "Running";
  if (counts?.failed) return "Failed";
  if (counts?.blocked) return "Blocked";
  if (run.status !== "complete" || !counts?.total || counts.total !== counts.passed) return "Incomplete";
  return "Passed";
}

export function regressionAdvice(suite: SuiteSummary, last?: SessionSummary) {
  if (last?.status === "running") return "Run in progress";
  if (!suite.enabledCount) return "Enable checks before running";
  if (!last) return "Run a baseline · no run on this site";
  if (last.suiteRun?.suiteRevision !== suite.revision) return "Run the updated suite";
  const counts = last.caseCounts;
  if (counts?.failed) return `Retest ${counts.failed} failed · ${counts.blocked} blocked`;
  if (counts?.blocked) return `Resolve ${counts.blocked} blocked before retrying`;
  if (last.status !== "complete" || counts?.total !== suite.enabledCount || counts.passed !== counts.total) return "Run the full suite · incomplete coverage";
  return "All enabled checks passed last time";
}
