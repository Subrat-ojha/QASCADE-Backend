"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { lazy, Suspense, useMemo, useState } from "react";
import { ArrowRight, BookOpen, ChevronDown, GitCompareArrows, History, PanelsTopLeft, Plus, Sparkles, Workflow } from "lucide-react";
import { applicationIndex, regressionAdvice, regressionOutcome } from "@/lib/application-view";
import { qualityReport } from "@/lib/quality-report";
import type { SessionSummary } from "@/lib/types";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Drawer } from "./components/ui/Overlay";
import RunMetrics from "./RunMetrics";
import ScopeCoverage from "./ScopeCoverage";
import QualityReport from "./QualityReport";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useImpact, useImpactHistory, useKnowledgeList, useRegressionSuites, useSession, useWorkspace } from "./data";
import { caseRows, findingHref, formatDate, runHref } from "./format";
import { Badge, SeverityBadge, StatusBadge } from "./components/ui/Badge";
import { EmptyState, PageHeader } from "./components/ui/Primitives";
import { ErrorState, LoadingState } from "./components/ui/Feedback";

const ImpactMap = lazy(() => import("./ImpactMap"));
const outcomeColor = { Passed: "bg-success", Failed: "bg-destructive", Blocked: "bg-warning", Running: "bg-primary", Incomplete: "bg-muted-foreground" };

function SuiteHistory({ history }: { history: SessionSummary[] }) {
  return <div className="mt-2 flex h-6 gap-0.5" aria-label="Regression runs, oldest first">
    {history.slice().reverse().map(item => {
      const outcome = regressionOutcome(item);
      const label = `${formatDate(item.createdAt)} · revision ${item.suiteRun?.suiteRevision} · ${outcome} · ${item.caseCounts?.total ?? "Unknown"} checks`;
      return <Tooltip key={item.id}><TooltipTrigger asChild>
        <Link href={runHref(item.id)} aria-label={label} className={`max-w-6 min-w-0 flex-1 rounded-sm hover:opacity-70 focus-visible:ring-2 focus-visible:ring-ring ${outcomeColor[outcome]}`} />
      </TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>;
    })}
  </div>;
}

const row = "flex items-center justify-between gap-3 rounded-lg border p-3 text-sm hover:border-primary/40 hover:bg-muted/40";
const heading = "flex items-center gap-2 text-base [&_svg]:size-4 [&_svg]:text-primary";
const hint = "text-sm text-muted-foreground";

export default function Applications() {
  const router = useRouter();
  const params = useSearchParams();
  const workspace = useWorkspace();
  const suites = useRegressionSuites();
  const changes = useImpactHistory();
  const knowledge = useKnowledgeList();
  const apps = useMemo(() => applicationIndex(workspace.sessions, suites.data?.suites ?? [], changes.data?.impacts ?? [], knowledge.data?.knowledge ?? []),
    [workspace.sessions, suites.data, changes.data, knowledge.data]);
  const origin = params.get("app") ?? apps.keys().next().value ?? "";
  const app = apps.get(origin);
  const tests = app?.runs.filter(run => !run.scenarioDiscoveryId) ?? [];
  const latest = tests.find(run => run.id === params.get("run")) ?? tests[0];
  const run = useSession(latest?.id ?? null);
  const selected = app?.changes.find(item => item.id === params.get("change")) ?? app?.changes[0];
  const impact = useImpact(selected?.id ?? null);
  const [panel, setPanel] = useState<"impact" | "report" | null>(null);
  const report = useMemo(() => run.session && qualityReport(run.session), [run.session]);
  const sources = [workspace, suites, changes, knowledge];
  const problem = sources.find(source => source.error);
  if (problem) return <ErrorState message={problem.error!} onRetry={problem.refresh} />;
  if (sources.some(source => source.loading)) return <LoadingState label="Loading applications…" />;
  if (!app) return <EmptyState icon={PanelsTopLeft} title={apps.size ? "Application not found" : "No applications yet"} body="Applications appear automatically after a test run or when you save a suite or knowledge base with a website URL." action={<Button asChild><Link href={apps.size ? "/applications" : "/exploration"}>{apps.size ? "View applications" : "Start a test run"}</Link></Button>} />;

  const query = new URLSearchParams({ app: origin });
  const counts = latest?.caseCounts;
  const cases = run.session ? caseRows(run.session) : [];
  const attention = cases.filter(test => test.status === "failed" || test.status === "blocked");
  const plan = impact.data?.impact;
  const history = new Map<string, SessionSummary[]>();
  for (const item of tests) {
    if (!item.suiteRun) continue;
    const id = item.suiteRun.suiteId;
    const runs = history.get(id);
    if (!runs) history.set(id, [item]);
    else if (runs.length < 30) runs.push(item);
  }

  return <div className="mx-auto w-full max-w-7xl p-4 md:p-8">
    <PageHeader title="Applications" description="Each website has its own history. Different protocols, hosts and ports are kept separate." actions={<>
      <Select value={origin} onValueChange={app => router.push(`/applications?${new URLSearchParams({ app })}`)}>
        <SelectTrigger aria-label="Application" className="max-w-[min(85vw,360px)]"><SelectValue /></SelectTrigger>
        <SelectContent>{Array.from(apps.keys(), url => <SelectItem key={url} value={url}>{url}</SelectItem>)}</SelectContent>
      </Select>
      <Button asChild><Link href={`/exploration?${query}`}><Plus />New test</Link></Button>
    </>} />
    {latest && <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              Selected run
              <Select value={latest.id} onValueChange={run => router.replace(`/applications?${new URLSearchParams({ app: origin, run, ...(selected && { change: selected.id }) })}`, { scroll: false })}>
                <SelectTrigger size="sm" aria-label="Test run"><SelectValue /></SelectTrigger>
                <SelectContent>{tests.map((item, index) => <SelectItem key={item.id} value={item.id}>{index === 0 ? "Latest" : item.suiteRun ? "Regression" : "Test run"} · {formatDate(item.createdAt)} · {item.id.slice(0, 6)}</SelectItem>)}</SelectContent>
              </Select>
              <StatusBadge status={latest.status} />
    </div>}
    {run.session && report && <RunMetrics key={run.session.id} run={run.session} report={report} />}
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-5">
        <Collapsible defaultOpen asChild><Card className="gap-0 overflow-hidden border-primary/25 pt-0 data-[state=closed]:pb-0">
          <CollapsibleTrigger className="group flex cursor-pointer items-center justify-between bg-linear-to-r from-primary/10 to-card p-5 text-left">
            <span className="flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-primary" />What should I test next?</span>
            <ChevronDown className="size-4 group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent><CardContent className="space-y-3 pt-4 wrap-anywhere">
            {plan?.status === "ready" && !plan.headRunId && !!plan.tests.length && <Link className={row} href={`/change-impact?id=${plan.id}`}>
              <span><strong>Review {plan.tests.length} suggested {plan.tests.length === 1 ? "check" : "checks"} for PR #{selected?.pullNumber}</strong><span className="mt-1 line-clamp-2 text-xs text-muted-foreground">{plan.summary}</span></span><ArrowRight className="size-4 shrink-0" />
            </Link>}
            {report && latest.status !== "running" && !!report.actions.length && <ul className="list-disc space-y-1 pl-4 text-sm">{report.actions.slice(0, 3).map(action => <li key={action}>{action}</li>)}</ul>}
            {run.error ? <ErrorState message={run.error} onRetry={run.refresh} /> : run.loading ? <LoadingState /> : !latest ? <p className={hint}>Start a test to establish a baseline for this website.</p> : <>
              {latest.status === "running" ? <p className={hint}>{run.session?.strategy?.review === "waiting" ? "Approve the strategy before testing starts." : "Testing is in progress. Results may change."}</p>
                : latest.status !== "complete" ? <p className={hint}>The run ended early. Review the activity log before retrying. Blocked checks are not passes.</p>
                : !attention.length && <p className={hint}>{counts?.total ? "No failed or blocked checks in this run. Review changes for gaps in coverage." : "No case outcomes available for this run."}</p>}
              {run.session?.bugs.map(bug => <Link className={row} key={bug.id} href={findingHref(latest.id, bug.id)}><span className="break-words">{bug.title}</span><SeverityBadge severity={bug.severity} /></Link>)}
              {!!attention.length && <details open={attention.length <= 4}><summary className="cursor-pointer text-sm font-medium">Review {attention.length} failed or blocked checks</summary><div className="mt-2 max-h-80 space-y-2 overflow-auto">
                {attention.map(test => <Link className={row} key={`${test.workerId}:${test.id}`} href={`/scenarios?${new URLSearchParams({ session: latest.id, worker: test.workerId, open: test.id })}`}>
                  <span className="min-w-0 break-words">{test.title}<span className="mt-1 line-clamp-2 text-xs text-muted-foreground">{test.notes || test.qa?.risk}</span></span><StatusBadge status={test.status} />
                </Link>)}
              </div></details>}
              <div className="flex flex-wrap gap-2"><Button size="sm" asChild><Link href={runHref(latest.id)}>Open run<ArrowRight /></Link></Button><Button variant="outline" size="sm" asChild><Link href={`/scenarios?session=${latest.id}`}>All cases</Link></Button>
                {!latest.suiteRun && latest.status !== "running" && <Button variant="outline" size="sm" asChild><Link href={`/exploration?from=${latest.id}`}>Reuse brief</Link></Button>}
              </div>
            </>}
            </CardContent></CollapsibleContent>
        </Card></Collapsible>
        {run.session && <ScopeCoverage key={run.session.id} run={run.session} />}
        <Card><CardHeader><CardTitle className={heading}><GitCompareArrows />Change impact</CardTitle></CardHeader><CardContent className="space-y-3 wrap-anywhere">
          <p className={hint}>Matching pull requests from your 20 most recent analyses. Suggested tests are not evidence of a pass.</p>
          {selected && <Select value={selected.id} onValueChange={change => router.replace(`/applications?${new URLSearchParams({ app: origin, change, ...(latest && { run: latest.id }) })}`, { scroll: false })}>
            <SelectTrigger aria-label="Pull request" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{app.changes.map(item => <SelectItem value={item.id} key={item.id}>{item.repository} #{item.pullNumber} · {item.title} · {formatDate(item.createdAt)}</SelectItem>)}</SelectContent>
          </Select>}
          {impact.error ? <ErrorState message={impact.error} onRetry={impact.refresh} /> : impact.loading ? <LoadingState /> : plan ? <>
            <p className="break-words text-sm">{plan.status === "ready" ? plan.summary : plan.status === "error" ? plan.error : "Analyzing changes…"}</p>
            {plan.status === "ready" && <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={hint}>{plan.graph.changedFiles.length} changed files · {plan.tests.length} suggested checks</p>
              <Button size="sm" variant="outline" onClick={() => setPanel("impact")}><Workflow />Dependency map</Button>
            </div>}
            <div className="max-h-80 space-y-2 overflow-auto">{plan.tests.map(test => <div key={test.id} className="rounded-lg border p-3 text-sm"><Badge tone={test.priority === "required" ? "amber" : "gray"}>{test.priority}</Badge> {test.title}<p className="mt-1 text-xs text-muted-foreground">{test.reason}</p></div>)}</div>
            <Button className="mr-2" size="sm" asChild><Link href={`/change-impact?id=${plan.id}`}>{plan.headRunId ? "Review results" : "Review impact and tests"}</Link></Button>
          </> : <p className={hint}>No matching analysis. Choose a pull request to identify affected tests.</p>}
          <Button variant="outline" size="sm" asChild><Link href={`/change-impact?${query}`}>Analyze a pull request</Link></Button>
        </CardContent></Card>
      </div>
      <div className="min-w-0 space-y-5">
        {report && <Card className="gap-3 border-primary/30 bg-primary/5 p-5 wrap-anywhere">
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">Release readiness · selected run</p>
          <h2 className="text-xl font-semibold">{latest.status === "running" ? "Assessment pending" : report.recommendation}</h2>
          <p className={hint}>{latest.status === "running" ? "Wait for this run to finish." : report.reasons[0] ?? "Advisory only. Results apply to the tested scope."}</p>
          <Button size="sm" variant="outline" className="self-start" onClick={() => setPanel("report")}>Quality report<ArrowRight /></Button>
        </Card>}
        <Card><CardHeader><CardTitle className={heading}><Workflow />Regression suites</CardTitle></CardHeader><CardContent className="space-y-3">
          {!app.suites.length && <p className={hint}>No active suites for this site. Save repeatable checks to avoid writing a new brief each time.</p>}
          {!!history.size && !!app.suites.length && <div className="space-y-2 text-xs text-muted-foreground">
            <p>Last 30 runs per suite, newest on the right. Select a run to inspect its checks. A pass may cover only a retry.</p>
            <div className="flex flex-wrap gap-2">{Object.entries(outcomeColor).map(([name, color]) => <span key={name} className="inline-flex items-center gap-1"><span className={`size-2 rounded-sm ${color}`} />{name}</span>)}</div>
          </div>}
          <TooltipProvider>{app.suites.map(suite => {
            const runs = history.get(suite.id);
            const last = runs?.[0];
            return <div key={suite.id} className="rounded-lg border p-3">
              <Link href={`/regression-suites?suite=${suite.id}`} className="flex items-center justify-between gap-2 text-sm hover:underline"><span className="min-w-0 wrap-anywhere"><strong>{suite.name}</strong> · {suite.enabledCount}/{suite.caseCount} enabled<span className="mt-1 block text-primary">{regressionAdvice(suite, last)}</span>{last && <span className="text-xs text-muted-foreground">Last run · {formatDate(last.createdAt)}</span>}</span><ArrowRight className="size-4 shrink-0" /></Link>
              {runs && <SuiteHistory history={runs} />}
            </div>;
          })}</TooltipProvider>
          <Button variant="outline" size="sm" asChild><Link href={`/regression-suites?${query}`}><Plus />New suite</Link></Button>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className={heading}><BookOpen />Requirements</CardTitle></CardHeader><CardContent className="space-y-2">
          {app.knowledge.map(kb => <Link key={kb.id} className={row} href={`/knowledge?kb=${kb.id}`}><span>{kb.name} · rev {kb.revision}</span><span>{kb.requirementCount} requirements</span></Link>)}
          {!app.knowledge.length && <p className={hint}>Set the application URL in a knowledge base to see its requirements here.</p>}
          <Button size="sm" variant="outline" asChild><Link href="/knowledge">Manage knowledge</Link></Button>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className={heading}><History />Run history · {app.runs.length}</CardTitle></CardHeader><CardContent className="max-h-[440px] space-y-2 overflow-auto">
          {!app.runs.length && <p className={hint}>No runs recorded for this website.</p>}
          {app.runs.map(item => <div key={item.id} className="space-y-1 border-b pb-3 last:border-0">
            <Link href={item.scenarioDiscoveryId ? `/scenario-discovery?discovery=${item.scenarioDiscoveryId}` : runHref(item.id)} className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium hover:underline">{item.suiteRun ? "Regression" : item.scenarioDiscoveryId ? "Discovery" : "Test run"} · {formatDate(item.createdAt)}<StatusBadge status={item.status} /></Link>
            {!item.scenarioDiscoveryId && <div className="flex flex-wrap gap-x-3 text-xs text-primary"><Link href={`/scenarios?session=${item.id}`}>{item.caseCounts ? `${item.caseCounts.passed} passed · ${item.caseCounts.failed} failed · ${item.caseCounts.blocked} blocked` : "View cases"}</Link><Link href={`/bugs?session=${item.id}`}>{item.bugs} findings</Link></div>}
          </div>)}
        </CardContent></Card>
      </div>
    </div>
    {panel === "impact" && plan && <Drawer open onClose={() => setPanel(null)} title="Dependency map" subtitle={`${selected?.repository} #${selected?.pullNumber}`} width="w-[740px]">
      <div className="p-4"><Suspense fallback={<LoadingState />}><ImpactMap graph={plan.graph} /></Suspense></div>
    </Drawer>}
    {panel === "report" && run.session && <Drawer open onClose={() => setPanel(null)} title="Quality report" subtitle={formatDate(run.session.createdAt)} width="w-[740px]">
      <div className="p-4"><QualityReport run={run.session} /></div>
    </Drawer>}
  </div>;
}
