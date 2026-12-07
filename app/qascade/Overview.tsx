"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, ArrowRight, BarChart3, Bug, Gauge, ListChecks, PlayCircle, Radar, type LucideIcon } from "lucide-react";
import type { CaseCounts, Severity } from "@/lib/types";
import { useFindings, useWorkspace } from "./data";
import { findingHref, formatDate, relativeTime, runHref, runTitle } from "./format";
import { Button } from "./components/ui/Button";
import { Card, CardHeader, EmptyState, PageHeader } from "./components/ui/Primitives";
import { SeverityBadge, StatusBadge, severityColor } from "./components/ui/Badge";
import { ErrorState, LoadingState } from "./components/ui/Feedback";

const severities: Severity[] = ["critical", "high", "medium", "low"];
const outcomes = [
  { key: "passed", label: "Passed", color: "#059669" },
  { key: "failed", label: "Failed", color: "#dc2626" },
  { key: "blocked", label: "Blocked", color: "#d97706" },
  { key: "not_applicable", label: "Not applicable", color: "#94a3b8" },
  { key: "running", label: "Running", color: "#0d9488" },
  { key: "pending", label: "Pending", color: "#cbd5e1" },
] as const;

function Kpi({ label, value, sub, icon: Icon, to }: { label: string; value: string; sub: string; icon: LucideIcon; to: string }) {
  return <Link href={to} className="group card text-left px-4 pt-3.5 pb-3 hover:border-slate-300 hover:shadow-card transition-all"><div className="flex items-center gap-2"><span className="size-7 rounded-md flex items-center justify-center bg-brand-50 text-brand-600"><Icon className="size-[15px]" /></span><span className="text-xs font-medium text-ink-500">{label}</span><ArrowRight className="ml-auto size-3.5 text-ink-300 opacity-0 group-hover:opacity-100" /></div><div className="mt-2.5"><div className="text-[26px] font-semibold tracking-tight text-ink-900 tabular-nums leading-none">{value}</div><div className="mt-2 text-xs text-ink-400">{sub}</div></div></Link>;
}

export default function Overview() {
  const router = useRouter();
  const { sessions, loading, error, refresh } = useWorkspace();
  const findings = useFindings();
  const totals: CaseCounts = { total: 0, passed: 0, failed: 0, blocked: 0, not_applicable: 0, running: 0, pending: 0 };
  let untracked = 0;
  let reported = 0;
  let active = 0;
  for (const session of sessions) {
    reported += session.bugs;
    if (session.status === "running") active++;
    if (!session.caseCounts) { untracked++; continue; }
    for (const key of Object.keys(totals) as (keyof CaseCounts)[]) totals[key] += session.caseCounts[key];
  }
  const topFindings = [...findings.findings].sort((a, b) => severities.indexOf(a.severity) - severities.indexOf(b.severity)).slice(0, 5);
  const activity = [...sessions].sort((a, b) => b.lastEventAt - a.lastEventAt).slice(0, 5);
  const count = (value: number) => (loading || error) && !sessions.length ? "—" : value.toLocaleString();

  return <>
    <PageHeader eyebrow={<span className="text-xs font-medium text-ink-500">QASCADE workspace</span>} title="Workspace overview" description="Recorded sessions, tracked case outcomes and reported findings across your workspace." actions={<><Button icon={PlayCircle} onClick={() => router.push("/executions")}>Executions</Button><Button variant="ai" size="md" icon={Radar} onClick={() => router.push("/exploration")}>New exploration</Button></>} />
    {error && <ErrorState message={error} onRetry={refresh} />}
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-4"><Kpi label="Recorded sessions" value={count(sessions.length)} sub="All retained session history" icon={PlayCircle} to="/executions" /><Kpi label="Tracked cases" value={count(totals.total)} sub={untracked ? `${untracked} legacy sessions have unknown case counts` : "Cases recorded by workers"} icon={ListChecks} to="/scenarios" /><Kpi label="Active sessions" value={count(active)} sub="Currently running sessions" icon={Activity} to="/executions?tab=running" /><Kpi label="Reported findings" value={count(reported)} sub="Observations awaiting your review" icon={Bug} to="/bugs" /></div>
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mt-4">
      <Card className="xl:col-span-2"><CardHeader title="Tracked case outcomes" sub="Current recorded results, not a coverage estimate" icon={BarChart3} actions={<Button size="xs" variant="ghost" iconRight={ArrowRight} onClick={() => router.push("/scenarios")}>View cases</Button>} />{loading && !sessions.length ? <LoadingState /> : totals.total ? <div className="p-4"><div className="flex items-center gap-6 mb-5"><div><div className="text-2xs text-ink-500">Tracked cases</div><div className="text-[22px] font-semibold tabular-nums text-ink-900">{totals.total}</div></div><p className="text-xs text-ink-400 max-w-md">A completed session is not a passed case. Pending, blocked and untracked outcomes are not counted as passes.</p></div><div className="flex h-5 rounded overflow-hidden bg-subtle" aria-label={outcomes.map((outcome) => `${outcome.label}: ${totals[outcome.key]}`).join(", ")}>{outcomes.filter((outcome) => totals[outcome.key]).map((outcome) => <span key={outcome.key} title={`${outcome.label}: ${totals[outcome.key]}`} style={{ width: `${totals[outcome.key] / totals.total * 100}%`, background: outcome.color }} />)}</div><div className="grid grid-cols-2 md:grid-cols-3 gap-4 mt-5">{outcomes.map((outcome) => <div key={outcome.key} className="flex items-center gap-2 text-xs"><span className="size-2 rounded-sm" style={{ background: outcome.color }} /><span className="text-ink-500">{outcome.label}</span><span className="ml-auto font-semibold tabular-nums">{totals[outcome.key]}</span></div>)}</div>{untracked > 0 && <p className="mt-5 text-xs text-ink-400">Case tracking is unknown for {untracked} legacy {untracked === 1 ? "session" : "sessions"}; those sessions are excluded from this breakdown.</p>}</div> : <EmptyState icon={BarChart3} title={untracked ? "Case tracking unavailable in legacy history" : "No tracked cases yet"} body="Worker case outcomes appear here when a session records them." />}</Card>
      <Card className="flex flex-col"><CardHeader title="Finding severity" sub="Reported observations" icon={Bug} />{findings.loading && !findings.findings.length ? <LoadingState /> : findings.error ? <ErrorState message={findings.error} onRetry={findings.refresh} /> : !findings.findings.length ? <EmptyState icon={Bug} title="No reported findings" /> : <div className="p-4 space-y-5">{severities.map((severity) => { const value = findings.findings.filter((finding) => finding.severity === severity).length; return <Link key={severity} href={`/bugs?severity=${severity}`} className="block"><div className="flex justify-between text-xs mb-2"><SeverityBadge severity={severity} /><span className="tabular-nums font-semibold">{value}</span></div><div className="h-2 rounded bg-subtle overflow-hidden"><div className="h-full" style={{ width: `${value / findings.findings.length * 100}%`, background: severityColor[severity] }} /></div></Link>; })}</div>}</Card>
    </div>
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mt-4">
      <Card className="xl:col-span-2 overflow-hidden"><CardHeader title="Reported findings" sub="Highest severity first" icon={Bug} actions={<Button size="xs" variant="ghost" iconRight={ArrowRight} onClick={() => router.push("/bugs")}>View all</Button>} />{findings.error ? <ErrorState message={findings.error} onRetry={findings.refresh} /> : findings.loading && !topFindings.length ? <LoadingState /> : !topFindings.length ? <EmptyState icon={Bug} title="No reported findings" body="Findings from browser workers appear here. Review their evidence before treating them as confirmed defects." /> : <ul>{topFindings.map((finding) => <li key={`${finding.runId}-${finding.id}`}><Link href={findingHref(finding.runId, finding.id)} className="flex items-center gap-3 px-4 py-2.5 border-b border-line last:border-0 hover:bg-subtle"><span className="font-mono text-xs text-ink-500 shrink-0">#{finding.id}</span><span className="flex-1 min-w-0"><span className="block text-[13px] font-medium text-ink-900 truncate">{finding.title}</span><span className="block text-2xs text-ink-400">{runTitle(finding.runPrompt)} · {relativeTime(finding.reportedAt ?? finding.runCreatedAt)}</span></span><SeverityBadge severity={finding.severity} /></Link></li>)}</ul>}</Card>
      <Card className="flex flex-col"><CardHeader title="Session activity" icon={Activity} />{!activity.length ? loading ? <LoadingState /> : <EmptyState icon={Activity} title="No session activity yet" /> : <ol className="flex-1 px-4 py-1.5">{activity.map((session) => <li key={session.id} className="relative pl-5 py-2"><span className="absolute left-[3px] top-0 bottom-0 w-px bg-line" /><span className="absolute left-0 top-3 size-[7px] rounded-full bg-brand-500 ring-2 ring-surface" /><Link href={runHref(session.id)} className="block"><div className="text-xs text-ink-900 truncate">{runTitle(session.prompt)}</div><div className="flex items-center gap-2 my-1"><StatusBadge status={session.status} /></div><div className="text-2xs text-ink-400">Last recorded activity · {relativeTime(session.lastEventAt)}</div></Link></li>)}</ol>}</Card>
    </div>
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mt-4">
      <Card className="xl:col-span-2 overflow-hidden"><CardHeader title="Recent executions" icon={PlayCircle} actions={<Button size="xs" variant="ghost" iconRight={ArrowRight} onClick={() => router.push("/executions")}>View all</Button>} />{loading && !sessions.length ? <LoadingState /> : !sessions.length ? <EmptyState icon={PlayCircle} title="No sessions yet" /> : <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Run</th><th>Target / brief</th><th>Status</th><th>Cases</th><th>Findings</th><th>Started</th></tr></thead><tbody>{sessions.slice(0, 5).map((session) => <tr key={session.id}><td><Link href={`/executions?open=${encodeURIComponent(session.id)}`} className="font-mono text-xs text-brand-700">{session.id.slice(0, 10)}</Link></td><td className="font-medium text-ink-900 max-w-[220px] truncate">{runTitle(session.prompt)}</td><td><StatusBadge status={session.status} /></td><td>{session.caseCounts?.total ?? "Unknown"}</td><td>{session.bugs}</td><td className="text-ink-500 whitespace-nowrap">{formatDate(session.createdAt)}</td></tr>)}</tbody></table></div>}</Card>
      <Card><CardHeader title="Workspace history" icon={Gauge} /><div className="p-4 space-y-3 text-xs text-ink-500"><p>{count(sessions.filter((session) => session.status === "complete").length)} completed sessions · completion is a lifecycle state, not a pass result.</p><p>{count(sessions.filter((session) => session.status === "error").length)} sessions ended with a run error.</p><p>{untracked ? `${untracked} legacy sessions do not include tracked case outcomes.` : "Only recorded case results are included in the outcome breakdown."}</p><Link href="/exploration" className="inline-flex items-center gap-1 text-brand-700 font-medium">Start a new exploration <ArrowRight className="size-3" /></Link></div></Card>
    </div>
  </>;
}
