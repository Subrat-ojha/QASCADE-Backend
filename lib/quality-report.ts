import { findingKey } from "./finding-id";
import type { Bug, CaseCounts, Session, TestCase } from "./types";

export function verificationLabel(verification: Bug["verification"]) {
  if (!verification) return "No independent check recorded";
  return { reproduced: "Reproduced", not_reproduced: "Not reproduced", inconclusive: "Inconclusive" }[verification.status];
}

export function qualityReport(run: Session) {
  const workers = run.workers?.filter(worker => !worker.verification);
  const counts: CaseCounts = { total: 0, pending: 0, running: 0, passed: 0, failed: 0, blocked: 0, not_applicable: 0 };
  const requirements = new Map((run.knowledge?.requirementIds ?? []).map(id => [id, { id, outcomes: [] as string[], tested: false }]));
  const findings = new Map(run.bugs.map(bug => [bug.id, run.parentId ? `#${bug.id}` : findingKey(run.id, bug.id)]));
  const cases: { test: TestCase; ref: string; high: boolean; links: string[] }[] = [];
  const missing: string[] = [];
  const unrated: string[] = [];
  const highRisk: string[] = [];
  const failed: string[] = [];
  const untested: string[] = [];

  function record(test: TestCase, worker?: string) {
    const ref = worker ? `${worker} / ${test.id}` : test.id;
    counts.total++;
    counts[test.status]++;
    const { qa, status } = test;
    const high = !!qa && qa.impact * qa.likelihood >= 6;
    const executed = status === "passed" || status === "failed";
    const observed = executed && !!test.notes?.trim();
    const links = test.bugIds?.map(id => findings.get(id) ?? `missing finding #${id}`) ?? [];
    cases.push({ test, ref, high, links });
    if (!qa) unrated.push(ref);
    if (high && (!observed || status === "failed")) highRisk.push(`${ref} (${status === "passed" ? "missing evidence" : status.replace("_", " ")}): ${qa.risk}`);
    if (status === "failed") failed.push(ref);
    if (!executed) untested.push(ref);
    if (status !== "pending" && status !== "running" && !test.notes?.trim()) missing.push(`${ref}: no recorded observation or reason`);
    if ((status === "failed" && !links.length) || test.bugIds?.some(id => !findings.has(id))) missing.push(`${ref}: missing finding link`);
    for (const id of qa?.requirementIds ?? []) {
      const requirement = requirements.get(id);
      if (!requirement) {
        missing.push(`${ref}: ${id} absent from the attached register`);
        continue;
      }
      requirement.outcomes.push(`${ref} (${status.replace("_", " ")}${executed && !observed ? ", no evidence" : ""})`);
      if (observed) requirement.tested = true;
    }
  }
  if (workers) {
    for (const worker of workers) for (const test of worker.testCases) record(test, worker.name);
  } else {
    for (const test of run.testCases ?? []) record(test);
  }

  const trace = Array.from(requirements.values());
  const uncovered = trace.filter(row => !row.tested).map(row => row.id);
  const answered = new Set(Array.from((run.strategy?.answers ?? "").matchAll(/^(\d+)\.[ \t]+\S/gm), match => Number(match[1])));
  const questions = (run.strategy?.questions ?? []).flatMap((question, index) =>
    answered.has(index + 1) ? [] : [`${index + 1}. ${question}`]);
  const exclusions = run.strategy?.exclusions ?? [];
  const serious: string[] = [];
  const other: string[] = [];
  for (const bug of run.bugs) {
    const key = findings.get(bug.id)!;
    (bug.severity === "critical" || bug.severity === "high" ? serious : other).push(key);
    if (!bug.expected.trim() || !bug.actual.trim() || !bug.steps.length) missing.push(`${key}: incomplete expected result, actual result or reproduction steps`);
    if (!bug.screenshot && !(bug.replay?.kind === "reproduction" && bug.replay.segments.length)) missing.push(`${key}: no screenshot or focused replay`);
  }

  const reasons: string[] = [];
  const actions: string[] = [];
  if (serious.length) {
    reasons.push(`Critical or high severity findings: ${serious.join(", ")}.`);
    actions.push(`Triage ${serious.join(", ")} first. Resolve or reconcile conflicting evidence and retest.`);
  }
  if (highRisk.length) {
    reasons.push(`High-risk cases without an evidenced pass: ${highRisk.length}.`);
    actions.push("Resolve failed or blocked high-risk cases and run remaining high-risk checks with evidence.");
  }
  if (failed.length) {
    reasons.push(`Failed cases: ${failed.join(", ")}.`);
    actions.push("Investigate failed assertions and rerun them after fixes.");
  }
  if (run.status !== "complete" || workers?.some(worker => worker.status !== "complete")) {
    reasons.push(`Run status: ${run.status}. Testing is incomplete.`);
    actions.push(run.status === "running" ? "Wait for final results." : "Review interrupted workers and rerun unfinished work.");
  }
  if (!counts.total || workers?.some(worker => !worker.testCases.length)) {
    reasons.push("Case coverage is missing for all or part of this run.");
    actions.push("Establish a test plan and record outcomes for each scope.");
  }
  if (untested.length) {
    reasons.push(`Blocked, unfinished or not applicable: ${untested.join(", ")}.`);
    actions.push("Remove blockers, confirm applicability and complete outstanding tests.");
  }
  if (missing.length) {
    reasons.push(`Evidence gaps: ${missing.length}.`);
    actions.push("Collect missing observations, finding evidence or trace links listed below.");
  }
  if (uncovered.length) {
    reasons.push(`Uncovered requirements: ${uncovered.join(", ")}.`);
    actions.push("Test uncovered requirements or agree which ones are outside this release.");
  } else if (!trace.length) {
    reasons.push("No requirement register was captured. Coverage against requirements is unknown.");
    actions.push("Compare the tested scope against release requirements.");
  }
  if (unrated.length || !run.strategy || !workers) {
    reasons.push(unrated.length ? `Risk not assessed: ${unrated.join(", ")}.` : "Run-level risk strategy or worker coverage is unavailable.");
    actions.push("Review scope and risk before relying on these results.");
  }
  if (other.length) {
    reasons.push(`Medium or low severity findings: ${other.join(", ")}.`);
    actions.push("Review remaining findings and document fixes or accepted risk.");
  }
  if (questions.length || exclusions.length || run.strategy?.review === "waiting" || run.strategy?.review === "expired") {
    if (questions.length) reasons.push("Strategy questions remain unanswered.");
    if (exclusions.length) reasons.push("Excluded areas were outside the test scope.");
    if (run.strategy?.review === "waiting" || run.strategy?.review === "expired") {
      reasons.push(`Strategy review: ${run.strategy.review === "waiting" && run.status !== "running" ? "not approved before the run ended" : run.strategy.review}.`);
    }
    actions.push("Confirm scope, exclusions and outstanding decisions with the release owner.");
  }
  const recommendation = serious.length || failed.length || highRisk.length ? "Hold release" : reasons.length ? "Review before release" : "Consider release for tested scope";
  if (!reasons.length) {
    reasons.push("All recorded cases passed with observations and every registered requirement has a tested case.");
    actions.push("Confirm the tested scope and residual risk with the release owner.");
  }
  return { recommendation, reasons, actions, counts, cases, highRisk, missing, trace, uncovered, questions, exclusions, findings };
}

// Keep observations from pages and agents on one line and out of Markdown syntax.
function plain(text: string) {
  return text.replace(/\s+/g, " ").replace(/[\\`*_{}[\]()<>#!|~&]/g, "\\$&");
}

export function qualityMarkdown(run: Session): string {
  const report = qualityReport(run);
  const { counts } = report;
  const lines = ["## Release advice", "", `**${report.recommendation}** — advisory only; not release approval.`, ""];
  function list(title: string, items: string[]) {
    if (items.length) lines.push(`### ${title}`, "", ...items.map(item => `- ${plain(item)}`), "");
  }
  list("Reasons", report.reasons);
  lines.push("### Prioritized actions", "", ...report.actions.map((action, i) => `${i + 1}. ${action}`), "");
  list("High-risk cases without an evidenced pass", report.highRisk);
  list("Missing evidence", report.missing);
  list("Exclusions", report.exclusions);
  list("Unanswered questions", report.questions);
  lines.push("### Test outcomes (verification excluded)", "", counts.total ? `${counts.passed} passed, ${counts.failed} failed, ${counts.blocked} blocked, ${counts.pending} pending, ${counts.running} running, ${counts.not_applicable} not applicable.` : "No test outcomes available.", "");
  for (const { test, ref, high, links } of report.cases) {
    const lineage = test.qa?.followUpOf ? `; follow-up of ${test.qa.followUpOf}` : "";
    lines.push(`- ${plain(`${ref}: ${test.title} — ${test.status.replace("_", " ")}${high ? "; high risk" : ""}${lineage}${links.length ? `; ${links.join(", ")}` : ""}`)}`);
  }
  lines.push("");
  list("Requirement traceability", report.trace.map(row => `${row.id} (${row.tested ? "tested" : "uncovered"}): ${row.outcomes.join(", ") || "no linked case"}`));
  if (run.bugs.length) lines.push("### Independent verification", "");
  for (const bug of run.bugs) {
    const check = bug.verification;
    lines.push(`- ${plain(`${report.findings.get(bug.id)} (${bug.severity}): ${verificationLabel(check)}${check ? ` by ${check.workerId} — ${check.notes}` : ""}`)}`);
    if (bug.businessImpact) lines.push(`  - Business impact: ${plain(bug.businessImpact)}`);
    if (bug.causeHypothesis) lines.push(`  - Root cause hypothesis (unconfirmed): ${plain(bug.causeHypothesis)}`);
    if (check?.screenshot) lines.push(`  - [Verifier screenshot](/api/sessions/${encodeURIComponent(check.workerId)}/files/${encodeURIComponent(check.screenshot)})`);
  }
  return lines.join("\n") + "\n";
}
