"use client";

import Link from "next/link";
import { Activity, ArrowRight, ArrowUpRight, BarChart3, Bug, CircleDollarSign, Gauge, ListChecks, PlayCircle, Plus, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import type { CaseCounts, LlmPricing, SessionSummary, Severity } from "@/lib/types";
import { useFindings, useWorkspace } from "./data";
import { findingHref, findingKey, formatCost, formatDate, formatTokens, relativeTime, runHref, runTitle } from "./format";
import { EmptyState, PageHeader } from "./components/ui/Primitives";
import { SeverityBadge, StatusBadge, severityColor } from "./components/ui/Badge";
import { ErrorState } from "./components/ui/Feedback";
import { CaseOutcomes } from "./CaseOutcomes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const severities: Severity[] = ["critical", "high", "medium", "low"];
const tile = "rounded-2xl";

function Kpi({ label, value, sub, icon: Icon, to }: { label: string; value: string; sub: string; icon: LucideIcon; to: string }) {
  return (
    <Link href={to} className={cn(tile, "group flex min-h-32 flex-col border bg-card p-5 shadow-xs transition-all outline-none hover:-translate-y-px hover:border-primary/30 hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50")}>
      <div className="flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" /></span>
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <ArrowUpRight className="ml-auto size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      </div>
      <div className="mt-auto pt-4 text-3xl font-semibold tracking-tight tabular-nums">{value}</div>
      <div className="mt-1 truncate text-xs text-muted-foreground">{sub}</div>
    </Link>
  );
}

function ViewAll({ href, label = "View all" }: { href: string; label?: string }) {
  return <CardAction><Button variant="ghost" size="sm" asChild><Link href={href}>{label}<ArrowRight /></Link></Button></CardAction>;
}

function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return <div className="space-y-2.5">{Array.from({ length: rows }, (_, index) => <Skeleton key={index} className="h-10 w-full" />)}</div>;
}

const sum = (runs: SessionSummary[], pick: (run: SessionSummary) => number) => runs.reduce((total, run) => total + pick(run), 0);
const agentsOf = (run: SessionSummary) => Math.max(1, run.workerCount);

function CostRow({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-3 border-b py-2.5 text-sm last:border-b-0"><span className="text-muted-foreground">{label}</span><span className="font-semibold tabular-nums">{value}</span></div>;
}

/** Estimated model spend from recorded token usage and the server's configured prices. */
function CostCard({ sessions, pricing, loading }: { sessions: SessionSummary[]; pricing?: LlmPricing; loading: boolean }) {
  const tracked = sessions.filter((run) => run.usage);
  const priced = tracked.filter((run) => run.cost !== undefined);
  const finished = priced.filter((run) => run.status !== "running");
  const total = sum(priced, (run) => run.cost!);
  const finishedCost = sum(finished, (run) => run.cost!);
  const tokensIn = sum(tracked, (run) => run.usage!.input);
  const tokensOut = sum(tracked, (run) => run.usage!.output);
  const untracked = sessions.length - tracked.length;
  const hasPrices = Boolean(pricing?.configured) || priced.length > 0;

  let body;
  if (loading && !sessions.length) body = <div className="space-y-3"><Skeleton className="h-10 w-32" /><ListSkeleton rows={3} /></div>;
  else if (!tracked.length) body = <p className="text-sm leading-relaxed text-muted-foreground">No usage recorded yet. Runs started from now on record the model tokens they use{hasPrices ? ", and their cost appears here." : "."}</p>;
  else body = (
    <>
      <div>
        <div className="text-xs text-muted-foreground">{hasPrices ? `Spent on ${priced.length} ${priced.length === 1 ? "run" : "runs"}` : "Model tokens used"}</div>
        <div className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{hasPrices ? formatCost(total) : formatTokens(tokensIn + tokensOut)}</div>
      </div>
      <div className="mt-3 border-t">
        {hasPrices && <CostRow label="Per run (avg)" value={finished.length ? formatCost(finishedCost / finished.length) : "—"} />}
        {hasPrices && <CostRow label="Per agent (avg)" value={finished.length ? formatCost(finishedCost / sum(finished, agentsOf)) : "—"} />}
        <CostRow label="Tokens in / out" value={`${formatTokens(tokensIn)} / ${formatTokens(tokensOut)}`} />
      </div>
    </>
  );

  return (
    <Card className={cn(tile, "gap-4 bg-gradient-to-br from-success/10 via-card to-card")}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CircleDollarSign className="size-4 text-muted-foreground" />Testing cost</CardTitle>
        <CardAction><Badge variant="secondary" className="font-normal">Estimated</Badge></CardAction>
      </CardHeader>
      <CardContent className="flex-1">{body}</CardContent>
      <CardFooter className="mt-auto text-xs leading-relaxed text-muted-foreground">
        {hasPrices && pricing?.configured
          ? `Tokens × $${pricing.inputPerMTok} in / $${pricing.outputPerMTok} out per million tokens. Averages use finished runs.`
          : "Set LLM_INPUT_PRICE_PER_MTOK and LLM_OUTPUT_PRICE_PER_MTOK on the server to see dollar estimates."}
        {untracked > 0 && tracked.length > 0 && ` ${untracked} older ${untracked === 1 ? "run has" : "runs have"} no usage data.`}
      </CardFooter>
    </Card>
  );
}

function RunCost({ run }: { run: SessionSummary }) {
  if (run.cost !== undefined) {
    return <>{formatCost(run.cost)}{run.workerCount > 1 && <span className="block text-xs font-normal text-muted-foreground">{formatCost(run.cost / run.workerCount)} / agent</span>}</>;
  }
  if (run.usage) return <span className="text-muted-foreground">{formatTokens(run.usage.input + run.usage.output)} tokens</span>;
  return <span className="text-muted-foreground">—</span>;
}

export default function Overview() {
  const { sessions, runtime, loading, error, refresh } = useWorkspace();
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
    <PageHeader
      title="Overview"
      description="Test runs, tracked case outcomes, reported findings and testing cost across your workspace."
      actions={<><Button variant="outline" asChild><Link href="/executions"><PlayCircle />Executions</Link></Button><Button asChild><Link href="/exploration"><Plus />New test run</Link></Button></>}
    />
    {error && <div className="mb-4"><ErrorState message={error} onRetry={refresh} /></div>}

    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      {/* Row 1: at-a-glance counts, most urgent first */}
      <Kpi label="Findings" value={count(reported)} sub="Awaiting your review" icon={Bug} to="/bugs" />
      <Kpi label="Running now" value={count(active)} sub="Runs in progress" icon={Activity} to="/executions?tab=running" />
      <Kpi label="Tracked cases" value={count(totals.total)} sub={untracked ? `${untracked} older runs have unknown case counts` : "Cases recorded by agents"} icon={ListChecks} to="/scenarios" />
      <Kpi label="Test runs" value={count(sessions.length)} sub="All retained run history" icon={PlayCircle} to="/executions" />

      {/* Row 2: what needs review, and what it is costing */}
      <Card className={cn(tile, "col-span-2 gap-0 overflow-hidden pb-0")}>
        <CardHeader className="pb-4"><CardTitle className="flex items-center gap-2"><Bug className="size-4 text-muted-foreground" />Top findings</CardTitle><CardDescription>Highest severity first</CardDescription><ViewAll href="/bugs" /></CardHeader>
        {findings.error ? <div className="px-6 pb-6"><ErrorState message={findings.error} onRetry={findings.refresh} /></div> : findings.loading && !topFindings.length ? <div className="px-6 pb-6"><ListSkeleton /></div> : !topFindings.length ? <EmptyState icon={Bug} title="No findings yet" body="Findings from agents appear here. Review their evidence before treating them as confirmed defects." /> : (
          <ul className="divide-y border-t">
            {topFindings.map((finding) => (
              <li key={`${finding.runId}-${finding.id}`}>
                <Link href={findingHref(finding.runId, finding.id)} className="flex items-center gap-3 px-6 py-3 transition-colors hover:bg-muted/50">
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">{findingKey(finding.runId, finding.id)}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{finding.title}</span><span className="block truncate text-xs text-muted-foreground">{runTitle(finding.runPrompt)} · {relativeTime(finding.reportedAt ?? finding.runCreatedAt)}</span></span>
                  <SeverityBadge severity={finding.severity} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className={cn(tile, "col-span-2 md:col-span-1")}>
        <CardHeader><CardTitle className="flex items-center gap-2"><Bug className="size-4 text-muted-foreground" />Finding severity</CardTitle><CardDescription>Reported by agents</CardDescription></CardHeader>
        <CardContent>
          {findings.loading && !findings.findings.length ? <ListSkeleton /> : findings.error ? <ErrorState message={findings.error} onRetry={findings.refresh} /> : !findings.findings.length ? <EmptyState icon={Bug} title="No findings yet" /> : (
            <div className="space-y-4">
              {severities.map((severity) => {
                const value = findings.findings.filter((finding) => finding.severity === severity).length;
                return (
                  <Link key={severity} href={`/bugs?severity=${severity}`} className="block rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                    <div className="mb-1.5 flex items-center justify-between text-xs"><SeverityBadge severity={severity} /><span className="font-semibold tabular-nums">{value}</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full transition-[width]" style={{ width: `${value / findings.findings.length * 100}%`, background: severityColor[severity] }} /></div>
                  </Link>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="col-span-2 flex md:col-span-1 [&>*]:flex-1">
        <CostCard sessions={sessions} pricing={runtime?.pricing} loading={loading} />
      </div>

      {/* Row 3: quality and recent movement */}
      <Card className={cn(tile, "col-span-2")}>
        <CardHeader><CardTitle className="flex items-center gap-2"><BarChart3 className="size-4 text-muted-foreground" />Case outcomes</CardTitle><CardDescription>Recorded results, not a coverage estimate</CardDescription><ViewAll href="/scenarios" label="View cases" /></CardHeader>
        <CardContent className="px-2 sm:px-2">{loading && !sessions.length ? <div className="px-4"><Skeleton className="h-40 w-full" /></div> : totals.total ? <CaseOutcomes totals={totals} untracked={untracked} /> : <EmptyState icon={BarChart3} title={untracked ? "Case tracking unavailable in older runs" : "No tracked cases yet"} body="Agent case outcomes appear here when a run records them." />}</CardContent>
      </Card>

      <Card className={cn(tile, "col-span-2 md:col-span-1")}>
        <CardHeader><CardTitle className="flex items-center gap-2"><Activity className="size-4 text-muted-foreground" />Recent activity</CardTitle></CardHeader>
        <CardContent>
          {!activity.length ? loading ? <ListSkeleton /> : <EmptyState icon={Activity} title="No activity yet" /> : (
            <ol className="relative space-y-1 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-border">
              {activity.map((session) => (
                <li key={session.id} className="relative pl-6">
                  <span className={`absolute top-3 left-0 size-[11px] rounded-full border-2 border-card ${session.status === "running" ? "bg-primary" : session.status === "error" ? "bg-destructive" : "bg-muted-foreground/40"}`} />
                  <Link href={runHref(session.id)} className="block rounded-md px-2 py-2 transition-colors hover:bg-muted/50">
                    <div className="truncate text-sm font-medium">{runTitle(session.prompt)}</div>
                    <div className="mt-1 flex items-center gap-2"><StatusBadge status={session.status} /><span className="text-xs text-muted-foreground">{relativeTime(session.lastEventAt)}</span></div>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      <Card className={cn(tile, "col-span-2 gap-3 bg-muted/30 shadow-none md:col-span-1")}>
        <CardHeader><CardTitle className="flex items-center gap-2"><Gauge className="size-4 text-muted-foreground" />Run history</CardTitle></CardHeader>
        <CardContent className="flex flex-1 flex-col gap-3 text-sm text-muted-foreground">
          <div className="flex gap-6">
            <div><div className="text-2xl font-semibold text-foreground tabular-nums">{count(sessions.filter((session) => session.status === "complete").length)}</div><div className="text-xs">completed</div></div>
            <div><div className="text-2xl font-semibold text-destructive tabular-nums">{count(sessions.filter((session) => session.status === "error").length)}</div><div className="text-xs">ended with an error</div></div>
          </div>
          <p className="text-xs">Completed is a lifecycle state, not a pass result.{untracked ? ` ${untracked} older runs do not include tracked case outcomes.` : ""}</p>
          <Button variant="link" className="mt-auto h-auto self-start p-0" asChild><Link href="/exploration">Start a new test run<ArrowRight /></Link></Button>
        </CardContent>
      </Card>

      {/* Row 4: full run list for reference */}
      <Card className={cn(tile, "col-span-2 gap-0 overflow-hidden pb-0 xl:col-span-4")}>
        <CardHeader className="pb-4"><CardTitle className="flex items-center gap-2"><PlayCircle className="size-4 text-muted-foreground" />Recent runs</CardTitle><ViewAll href="/executions" /></CardHeader>
        {loading && !sessions.length ? <div className="px-6 pb-6"><ListSkeleton /></div> : !sessions.length ? <EmptyState icon={PlayCircle} title="No runs yet" action={<Button asChild><Link href="/exploration">New test run</Link></Button>} /> : (
          <Table>
            <TableHeader><TableRow className="bg-muted/40 hover:bg-muted/40"><TableHead className="pl-6">Run</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Agents</TableHead><TableHead className="text-right">Cases</TableHead><TableHead className="text-right">Findings</TableHead><TableHead className="text-right">Cost</TableHead><TableHead className="pr-6">Started</TableHead></TableRow></TableHeader>
            <TableBody>
              {sessions.slice(0, 6).map((session) => (
                <TableRow key={session.id}>
                  <TableCell className="max-w-[280px] pl-6"><Link href={`/executions?open=${encodeURIComponent(session.id)}`} className="block truncate font-medium hover:underline">{runTitle(session.prompt)}</Link><span className="font-mono text-xs text-muted-foreground">{session.id.slice(0, 10)}</span></TableCell>
                  <TableCell><StatusBadge status={session.status} /></TableCell>
                  <TableCell className="text-right tabular-nums">{session.workerCount || <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="text-right tabular-nums">{session.caseCounts?.total ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="text-right tabular-nums">{session.bugs}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums"><RunCost run={session} /></TableCell>
                  <TableCell className="pr-6 text-muted-foreground">{formatDate(session.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  </>;
}
