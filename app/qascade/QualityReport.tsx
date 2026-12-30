import Link from "next/link";
import { qualityReport, verificationLabel } from "@/lib/quality-report";
import type { Session } from "@/lib/types";
import { SeverityBadge, StatusBadge } from "./components/ui/Badge";
import { findingHref } from "./format";

function ReportList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </section>
  );
}

export default function QualityReport({ run }: { run: Session }) {
  const report = qualityReport(run);
  const { counts } = report;
  return (
    <div className="space-y-5 text-sm wrap-anywhere">
      <section className="space-y-2 rounded-lg border bg-muted/30 p-4">
        <h3 className="text-base font-semibold">{report.recommendation}</h3>
        <p className="text-xs text-muted-foreground">Advisory only. These observations do not establish release readiness beyond the tested scope.</p>
        <ul className="list-disc space-y-1 pl-5">{report.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
      </section>
      <section>
        <h3 className="font-semibold">Prioritized actions</h3>
        <ol className="mt-1 list-decimal space-y-1 pl-5 marker:font-semibold">{report.actions.map(action => <li key={action}>{action}</li>)}</ol>
      </section>
      <ReportList title="High-risk cases without an evidenced pass" items={report.highRisk} />
      <ReportList title="Missing evidence" items={report.missing} />
      <ReportList title="Exclusions" items={report.exclusions} />
      <ReportList title="Unanswered questions" items={report.questions} />
      {!!run.bugs.length && (
        <section>
          <h3 className="font-semibold">Independent verification</h3>
          <ul className="mt-2 divide-y rounded-lg border">
            {run.bugs.map(bug => (
              <li key={bug.id} className="space-y-1 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={bug.severity} />
                  <Link className="font-medium text-primary hover:underline" href={findingHref(run.id, bug.id)}>{report.findings.get(bug.id)} · {bug.title}</Link>
                </div>
                <p>{verificationLabel(bug.verification)}{bug.verification && <span className="text-muted-foreground"> — {bug.verification.notes}</span>}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!report.trace.length && (
        <section>
          <h3 className="font-semibold">Requirement traceability</h3>
          <p className="mt-1 text-xs text-muted-foreground">{run.knowledge?.name} · revision {run.knowledge?.revision}. Tested means at least one linked pass or failure with observations, not full coverage.</p>
          <dl className="mt-2 divide-y rounded-lg border">
            {report.trace.map(row => (
              <div key={row.id} className="flex flex-wrap gap-x-4 gap-y-1 p-3">
                <dt className="font-medium">{row.id} · {row.tested ? "Tested" : "Uncovered"}</dt>
                <dd className="text-muted-foreground">{row.outcomes.join(", ") || "No linked case"}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section>
        <h3 className="font-semibold">Test outcomes</h3>
        <p className="mt-1 text-muted-foreground tabular-nums">{counts.total ? `${counts.passed} passed · ${counts.failed} failed · ${counts.blocked} blocked · ${counts.pending} pending · ${counts.running} running · ${counts.not_applicable} not applicable` : "No case outcomes available."}</p>
        {!!counts.total && (
          <details className="mt-2 rounded-lg border">
            <summary className="cursor-pointer p-3 font-medium">Case evidence ({counts.total}, verification excluded)</summary>
            <ul className="divide-y border-t">
              {report.cases.map(({ test, ref, links }, index) => (
                <li key={index} className="space-y-1 p-3">
                  <div className="flex flex-wrap items-center gap-2"><StatusBadge status={test.status} /><span className="font-medium">{ref} · {test.title}</span></div>
                  {test.qa?.followUpOf && <p>Follow-up of {test.qa.followUpOf}</p>}
                  <p className="whitespace-pre-wrap text-muted-foreground">{test.notes?.trim() || "No observation recorded."}</p>
                  {!!links.length && <p>Findings: {links.join(", ")}</p>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </div>
  );
}
