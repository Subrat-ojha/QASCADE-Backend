import { Bug, ChevronDown, ClipboardCheck, ListChecks, ShieldAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { CaseCounts, Session } from "@/lib/types";

export default function RunMetrics({ run, report }: {
  run: Session;
  report: { counts: CaseCounts; trace: { id: string; tested: boolean }[]; uncovered: string[]; highRisk: string[]; cases: { test: { qa?: unknown } }[] };
}) {
  const { counts, trace, uncovered, highRisk } = report;
  const tested = trace.length - uncovered.length;
  const tracked = run.workers || run.testCases;
  const rated = report.cases.filter(item => item.test.qa).length;
  const cards = [
    { title: "Planned checks", icon: ListChecks, value: tracked ? counts.total : "Unknown", detail: tracked ? `${counts.passed} passed · ${counts.failed} failed · ${counts.blocked} blocked` : "No case tracking",
      lines: tracked ? [`${counts.running} running · ${counts.pending} pending · ${counts.not_applicable} not applicable`, "Independent verification checks are excluded."] : ["This run has no recorded test plan."] },
    { title: "Requirements tested", icon: ClipboardCheck, value: trace.length ? `${tested}/${trace.length}` : "Unknown", detail: trace.length ? `${uncovered.length} without evidence` : "No register attached",
      lines: trace.length ? trace.map(item => `${item.id} · ${item.tested ? "Observed" : "Not tested"}`) : ["Attach a knowledge base with requirements before starting a run."] },
    { title: "Findings", icon: Bug, value: run.bugs.length, detail: `${run.bugs.filter(b => b.severity === "critical" || b.severity === "high").length} critical or high`,
      lines: ["critical", "high", "medium", "low"].map(level => `${run.bugs.filter(b => b.severity === level).length} ${level}`) },
    { title: "High-risk gaps", icon: ShieldAlert, value: rated ? highRisk.length : "Unknown", detail: rated ? `${rated} of ${counts.total} checks rated` : "No risk ratings", lines: highRisk.length ? highRisk : [rated ? "No rated high-risk checks lack a recorded pass. Unrated checks are not included." : "Risk cannot be assessed without rated checks."] },
  ];
  return <div className="mb-5 grid grid-cols-2 items-start gap-3 xl:grid-cols-4">
    {cards.map(({ title, icon: Icon, value, detail, lines }) => <Collapsible key={title} asChild><Card className="min-w-0 gap-0 py-0 hover:border-primary/40">
      <CollapsibleTrigger className="group flex w-full cursor-pointer flex-col gap-1 rounded-xl p-3 text-left focus-visible:ring-2 focus-visible:ring-ring sm:p-4">
        <span className="flex w-full items-center gap-2 text-xs font-medium text-muted-foreground"><Icon className="size-4 shrink-0 text-primary" />{title}<ChevronDown className="ml-auto size-3 shrink-0 motion-safe:transition-transform group-data-[state=open]:rotate-180" /></span>
        <strong className="text-2xl font-semibold tracking-tight tabular-nums">{value}</strong><span className="text-xs text-muted-foreground">{detail}</span>
      </CollapsibleTrigger>
      <CollapsibleContent><ul className="max-h-52 space-y-2 overflow-auto border-t p-3 text-xs wrap-anywhere">{lines.map((line, index) => <li key={index}>{line}</li>)}</ul></CollapsibleContent>
    </Card></Collapsible>)}
  </div>;
}
