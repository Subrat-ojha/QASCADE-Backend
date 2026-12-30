"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, BookOpen, Bug, ChevronDown, CircleDollarSign, Info, Layers, ListChecks, Loader2, Radar, RotateCcw, Square } from "lucide-react";
import { cn } from "cn";
import { stopRun, useSession, useWorkspace } from "./data";
import { artifactUrl, countCases, findingHref, findingKey, formatCost, formatTokens, runCostParts, runTitle } from "./format";
import type { Session } from "@/lib/types";
import RunMedia, { NoAgentSession } from "./RunMedia";
import SessionLog from "./SessionLog";
import GuidanceBox from "./GuidanceBox";
import StrategyReview from "./StrategyReview";
import { LogoMark } from "./components/ui/Logo";
import { SeverityBadge, StatusBadge } from "./components/ui/Badge";
import { EmptyState } from "./components/ui/Primitives";
import { CaseProgressStrip } from "@/components/ui/case-progress-strip";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export default function LiveWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const workspace = useWorkspace();
  const requestedId = params.get("session") || workspace.sessions.find((session) => session.status === "running")?.id || workspace.sessions[0]?.id || null;
  const requested = useSession(requestedId);
  const parent = useSession(requested.session?.parentId ?? null);
  const run = requested.session?.parentId ? parent.session : requested.session;
  const [selection, setSelection] = useState<{ runId: string; workerId: string | null; follow: boolean }>({ runId: "", workerId: null, follow: true });
  const follow = selection.runId !== run?.id || selection.follow;
  const workers = run?.workers;
  const lastActivity = useMemo(() => {
    const latest = new Map<string, number>();
    for (const event of run?.events ?? []) {
      if (!event.workerId) continue;
      latest.set(event.workerId, Math.max(latest.get(event.workerId) ?? 0, event.at));
    }
    return latest;
  }, [run?.events]);
  const activeWorkerId = useMemo(() => {
    if (!workers?.length) return undefined;
    const running = workers.filter((worker) => worker.status === "running");
    const pool = running.length ? running : workers;
    return [...pool].sort((a, b) => (lastActivity.get(b.id) ?? 0) - (lastActivity.get(a.id) ?? 0))[0]?.id;
  }, [workers, lastActivity]);
  const selectedWorkerId = follow ? activeWorkerId ?? workers?.find((worker) => worker.status === "queued")?.id ?? workers?.[0]?.id : selection.workerId;
  const worker = workers?.find((item) => item.id === selectedWorkerId);
  const child = useSession(worker?.hasSession ? worker.id : null);
  const media = workers ? child.session : run;
  const [stopOpen, setStopOpen] = useState(false);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [findingsOpen, setFindingsOpen] = useState(true);
  const [stopState, setStopState] = useState<{ id: string; phase: "requesting" | "cleanup"; error?: string } | null>(null);

  async function stop() {
    if (!run) return;
    setStopOpen(false);
    setStopState({ id: run.id, phase: "requesting" });
    try {
      const result = await stopRun(run.id);
      setStopState({ id: run.id, phase: "cleanup", ...(result.stopped ? {} : { error: "The server did not accept a stop request. Refreshing the session state." }) });
      void requested.refresh();
      void parent.refresh();
      void workspace.refresh();
    } catch (cause) {
      setStopState({ id: run.id, phase: "cleanup", error: cause instanceof Error ? cause.message : "The stop request failed." });
    }
  }

  if (requested.error || parent.error) return <div className="p-6"><ErrorState message={requested.error ?? parent.error ?? "The session could not be loaded."} onRetry={() => { void requested.refresh(); void parent.refresh(); }} /></div>;
  if (!run) return (
    <div className="flex h-full min-h-[480px] items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border bg-card shadow-xs">
        {requested.loading || parent.loading || workspace.loading ? <LoadingState label="Loading workspace…" />
          : workspace.error ? <div className="p-4"><ErrorState message={workspace.error} onRetry={workspace.refresh} /></div>
          : <EmptyState icon={Radar} title="No test run selected" body="Start a test run or open one from your history." action={<Button asChild><Link href="/exploration">New test run</Link></Button>} />}
      </div>
    </div>
  );

  const counts = countCases(run);
  const discovery = worker && !worker.hasSession && run.status !== "running" && !run.videos.length
    ? run.events.find(event => event.type === "step" && !event.workerId && event.workerName === "Discovery" && event.screenshot)
    : undefined;
  const stopping = stopState?.id === run.id && !stopState.error && run.status === "running";
  const activeCount = workers?.filter((item) => item.status === "running").length ?? 0;

  return <div className="flex h-full min-h-0 flex-col">
    <div className="relative z-10 flex min-h-12 shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b bg-background px-4 py-1.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center"><LogoMark className="size-9" /></span>
        <div className="min-w-0">
          <div className="flex items-center gap-2"><h1 className="max-w-[260px] truncate text-sm font-semibold">{runTitle(run.prompt)}</h1><StatusBadge status={run.status} /></div>
          <Tooltip><TooltipTrigger asChild><p className="w-fit text-xs text-muted-foreground">{workers ? `${activeCount} active · ${workers.length} planned ${workers.length === 1 ? "agent" : "agents"}` : "Recorded session"}</p></TooltipTrigger><TooltipContent>The planner chooses the number of agents from the brief; it is not a fixed count.</TooltipContent></Tooltip>
        </div>
      </div>
      <div className="flex min-w-[180px] max-w-sm flex-1 items-center gap-3">
        {counts ? <><CaseProgressStrip cases={workers ? workers.flatMap((item) => item.testCases) : run.testCases ?? []} /><span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{counts.passed + counts.failed}/{counts.total} tested{counts.blocked > 0 && ` · ${counts.blocked} blocked`}</span></> : <span className="text-xs text-muted-foreground">Legacy case tracking unknown</span>}
      </div>
      <div className="ml-auto flex items-center gap-2">
        {(run.strategy || run.status !== "running") && <StrategyReview key={run.id} run={run} />}
        <Button variant="outline" size="sm" asChild><Link href={`/exploration?from=${encodeURIComponent(run.id)}`}><RotateCcw />Reuse brief</Link></Button>
        {run.status === "running" && <Button variant="outline" size="sm" className="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={stopping} onClick={() => setStopOpen(true)}>{stopping ? <Loader2 className="animate-spin" /> : <Square />}{stopping ? "Stopping…" : "Stop run"}</Button>}
      </div>
    </div>
    {stopState?.id === run.id && <div role="status" className={cn("border-b px-4 py-2 text-xs", stopState.error ? "bg-destructive/10 text-destructive" : "bg-amber-500/10 text-amber-800 dark:text-amber-300")}>{stopState.error ? <>{stopState.error} <Button variant="link" size="xs" className="h-auto p-0 text-inherit underline" onClick={stop}>Retry stop request</Button></> : run.status === "running" ? stopState.phase === "requesting" ? "Sending stop request…" : "Stop requested. Agents are closing browsers and finalizing evidence; the run stays running until cleanup finishes." : "Run ended. Available evidence and reported findings have been kept."}</div>}
    {(run.status !== "running" || run.runUsage || run.jira || run.knowledge) && <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/40 px-4 py-1 text-xs text-muted-foreground [&>*+*]:border-l [&>*+*]:pl-3">
      {(run.status !== "running" || run.runUsage) && <RunCost run={run} />}
      {run.jira && <RunJira run={run} />}
      {run.knowledge && <div className="flex min-w-0 items-center gap-1.5"><BookOpen className="size-3.5 shrink-0 text-primary" /><span className="font-medium text-foreground">Knowledge</span><Link href={`/knowledge?kb=${encodeURIComponent(run.knowledge.id)}`} className="max-w-[200px] truncate font-medium text-primary underline-offset-2 hover:underline">{run.knowledge.name}</Link><span className="tabular-nums">rev {run.knowledge.revision} · {run.knowledge.requirementIds.length} {run.knowledge.requirementIds.length === 1 ? "req" : "reqs"}</span><Hint>Frozen at run start and used as the oracle for expected behaviour. Later edits do not change this run.</Hint></div>}
    </div>}
    <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[400px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden xl:grid-cols-[440px_minmax(0,1fr)]">
      <section className="order-last flex min-h-[480px] flex-col border-r bg-background lg:order-none lg:min-h-0"><div className="min-h-0 flex-1"><SessionLog run={run} worker={worker} media={media} logsLoading={Boolean(worker && worker.status !== "queued" && child.loading)} counts={counts} onStopRequest={() => setStopOpen(true)} /></div><GuidanceBox key={run.id} run={run} /></section>

      {/* Toolbar, scope, preview and findings all fit the viewport: only the scope and findings lists scroll, never the whole pane. */}
      <section className="flex min-h-[640px] flex-col bg-muted/30 lg:min-h-0">
        <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-background px-4 py-2">
          <Layers className="size-4 shrink-0 text-muted-foreground" />
          {workers?.length ? <>
            <Select value={selectedWorkerId ?? ""} onValueChange={(value) => setSelection({ runId: run.id, workerId: value, follow: false })}>
              <SelectTrigger size="sm" className="max-w-sm min-w-[200px] flex-1" aria-label="Select agent"><SelectValue placeholder="Select an agent" /></SelectTrigger>
              <SelectContent>{workers.map((item) => <SelectItem key={item.id} value={item.id}><span className={cn("size-1.5 rounded-full", item.status === "running" ? "bg-primary" : item.status === "queued" ? "bg-muted-foreground/50" : item.status === "error" ? "bg-destructive" : "bg-emerald-500")} />{item.name}<span className="text-muted-foreground">· {item.status}</span></SelectItem>)}</SelectContent>
            </Select>
            <div className="flex items-center gap-2"><Checkbox id="follow-worker" checked={follow} onCheckedChange={(checked) => setSelection({ runId: run.id, workerId: selectedWorkerId ?? null, follow: checked === true })} /><Label htmlFor="follow-worker" className="text-xs font-normal whitespace-nowrap text-muted-foreground">Follow active agent</Label></div>
          </> : <span className="text-xs text-muted-foreground">{workers ? "Agent plan pending" : run.workerName ?? "Recorded browser session"}</span>}
          {worker && <span className="ml-auto text-xs whitespace-nowrap text-muted-foreground tabular-nums">{worker.testCases.length} cases · {worker.bugs} {worker.bugs === 1 ? "finding" : "findings"}</span>}
        </div>

        {worker && (worker.scope || worker.summary) && (
          <div className="shrink-0 border-b bg-background px-4 py-2 text-xs">
            <div className="flex items-start gap-3">
              <div className={cn("min-w-0 flex-1 space-y-1.5 text-muted-foreground", scopeOpen && "max-h-40 overflow-y-auto pr-1")}>
                {worker.scope && <p className={cn("whitespace-pre-wrap", !scopeOpen && "line-clamp-1")}><span className="mr-1.5 font-medium text-foreground">Scope</span>{worker.scope}</p>}
                {worker.summary && (scopeOpen || !worker.scope) && <p className={cn("whitespace-pre-wrap", !scopeOpen && "line-clamp-1")}><span className="mr-1.5 font-medium text-foreground">Summary</span>{worker.summary}</p>}
              </div>
              <Button variant="link" size="xs" className="h-auto shrink-0 p-0" aria-expanded={scopeOpen} onClick={() => setScopeOpen((open) => !open)}>{scopeOpen ? "Less" : "More"}</Button>
            </div>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col p-3">
          {workers?.length === 0 ? <div className="flex flex-1 items-center justify-center rounded-xl border bg-card"><EmptyState icon={Layers} title={run.status === "running" ? "Planning specialist agents" : "No agents were planned"} body="A browser preview is available once an agent starts." /></div>
            : worker && !worker.hasSession ? <div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-xl border bg-card">
              <NoAgentSession run={run} />
              {run.status !== "running" && run.videos.length > 0 ? <section className="px-3 pb-3">
                <h2 className="mb-2 text-sm font-medium">Initial site inspection · not an agent recording</h2>
                <RunMedia session={run} />
              </section> : discovery?.type === "step" && discovery.screenshot && <figure className="px-3 pb-3">
                <figcaption className="mb-2 text-sm font-medium">Initial site inspection · before testing</figcaption>
                <img className="w-full rounded-md border" src={artifactUrl(run.id, discovery.screenshot)} alt="Page captured during discovery" />
              </figure>}
            </div>
            : child.error && workers ? <ErrorState message={child.error} onRetry={child.refresh} />
            : media ? <RunMedia key={media.id} session={media} fill />
            : <div className="flex flex-1 items-center justify-center rounded-xl border bg-card"><LoadingState label="Loading agent browser session…" /></div>}
        </div>

        <Collapsible open={findingsOpen} onOpenChange={setFindingsOpen} className="shrink-0 border-t bg-background">
          <div className="flex h-11 items-center gap-2 px-3">
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" aria-controls="run-findings" className="-ml-1 min-w-0 gap-2 px-2">
                <ChevronDown className={cn("text-muted-foreground transition-transform", !findingsOpen && "-rotate-90")} />
                <Bug className="text-muted-foreground" />
                <span className="font-semibold">Reported findings</span>
                <span className={cn("rounded-full px-1.5 text-[11px] font-semibold tabular-nums", run.bugs.length ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>{run.bugs.length}</span>
              </Button>
            </CollapsibleTrigger>
            {!findingsOpen && run.bugs.length > 0 && <span className="min-w-0 truncate text-xs text-muted-foreground">Latest: {run.bugs[run.bugs.length - 1].title}</span>}
            <Button variant="link" size="sm" className="ml-auto shrink-0" asChild><Link href={`/bugs?session=${encodeURIComponent(run.id)}`}>All findings<ArrowRight /></Link></Button>
          </div>
          <CollapsibleContent id="run-findings" className="max-h-[28vh] overflow-y-auto border-t">
            {!run.bugs.length ? <p className="px-4 py-3 text-xs text-muted-foreground">No findings reported yet. An empty list does not mean the target is defect-free.</p>
              : <ul className="divide-y">{run.bugs.map((bug) => <li key={bug.id}><Link href={findingHref(run.id, bug.id)} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50"><span className="font-mono text-xs text-muted-foreground">{findingKey(run.id, bug.id)}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{bug.title}</span><span className="text-xs text-muted-foreground">{bug.sourceWorker ?? "Session finding"}</span></span><SeverityBadge severity={bug.severity} /></Link></li>)}</ul>}
          </CollapsibleContent>
        </Collapsible>
      </section>
    </div>
    <AlertDialog open={stopOpen} onOpenChange={setStopOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Stop this test run?</AlertDialogTitle>
          <AlertDialogDescription>All active agents are cancelled. Closing browsers and finalizing evidence may take a moment. {run.bugs.length} reported {run.bugs.length === 1 ? "finding is" : "findings are"} kept; cases without a final result are not treated as passed.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep running</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={() => void stop()}><Square />Stop run</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}

/** Explanatory text kept out of the status line until hovered or focused. */
function Hint({ children }: { children: ReactNode }) {
  return <Tooltip><TooltipTrigger asChild><button type="button" aria-label="More information" className="inline-flex shrink-0 rounded-full text-muted-foreground/70 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><Info className="size-3.5" /></button></TooltipTrigger><TooltipContent className="max-w-xs">{children}</TooltipContent></Tooltip>;
}

/** Estimated cost from reported usage across the run and its agents. */
function RunCost({ run }: { run: Session }) {
  const { usage, cost, perAgent } = runCostParts(run);
  return <div className="flex items-center gap-1.5">
    <CircleDollarSign className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" /><span className="font-medium text-foreground">Cost</span>
    {!usage ? <><span>No usage recorded</span><Hint>The run made no model calls, or it predates token tracking.</Hint></> : <>
      <span className="font-semibold text-foreground tabular-nums">{cost !== undefined ? formatCost(cost) : "Prices not set"}</span>
      <span className="tabular-nums">· {formatTokens(usage.input)} in / {formatTokens(usage.output)} out · {usage.calls} {usage.calls === 1 ? "call" : "calls"}{perAgent !== undefined && <> · {formatCost(perAgent)}/agent</>}</span>
      <Hint>{cost !== undefined ? "Estimate from token counts × configured model prices." : "Set LLM_INPUT_PRICE_PER_MTOK and LLM_OUTPUT_PRICE_PER_MTOK on the server to see dollars."}</Hint>
    </>}
  </div>;
}

/** What a Jira-linked run retests and, once it ends, what it wrote back. */
function RunJira({ run }: { run: Session }) {
  const jira = run.jira!;
  // Only issues marked fixed are verified; runs from before the split retested every listed issue.
  const known = (jira.knownIssues ?? []).filter((issue) => issue.fixed !== false);
  const sync = jira.sync;
  const issueLink = (key: string, url: string) => <a key={key} href={url} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-2 hover:underline">{key}</a>;
  const join = (items: ReactNode[]) => items.flatMap((item, index) => (index ? [", ", item] : [item]));
  const outcome = (name: "reproduced" | "not_reproduced" | "unverified") => sync?.retested.filter((item) => item.outcome === name) ?? [];
  return <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
    <span className="flex items-center gap-1.5 font-medium text-foreground"><ListChecks className="size-3.5 text-primary" />Jira</span>
    {jira.reference && <span className="max-w-full truncate" title={jira.reference.summary}>Requirements from {issueLink(jira.reference.key, `${jira.baseUrl}/browse/${jira.reference.key}`)} · {jira.reference.summary}</span>}
    {jira.loadError ? <span className="text-destructive">Could not load Jira issues: {jira.loadError}</span>
      : !sync ? <>
        {jira.retestKnown && <span>{known.length ? <>Verifying {known.length} fixed {known.length === 1 ? "issue" : "issues"}: {join(known.map((issue) => issueLink(issue.key, issue.url)))}</> : run.status === "running" && !jira.knownIssues ? "Loading Jira issues…" : "No issues marked fixed to verify"}</span>}
        {jira.autoFile && <span>{run.status === "running" ? "New findings are filed when the run ends." : "Results were not written to Jira for this run."}</span>}
      </> : <>
        {sync.retested.length > 0 && <>
          {outcome("not_reproduced").length > 0 && <span><strong className="text-emerald-700 dark:text-emerald-400">Fix verified:</strong> {join(outcome("not_reproduced").map((item) => issueLink(item.key, item.url)))}</span>}
          {outcome("reproduced").length > 0 && <span><strong className="text-destructive">Fix failed, still reproduces:</strong> {join(outcome("reproduced").map((item) => issueLink(item.key, item.url)))}</span>}
          {outcome("unverified").length > 0 && <span><strong className="text-foreground">Unverified:</strong> {join(outcome("unverified").map((item) => issueLink(item.key, item.url)))}</span>}
        </>}
        {jira.autoFile && <span><strong className="text-foreground">Filed:</strong> {sync.filed.length ? join(sync.filed.map((item) => issueLink(item.key, item.url))) : "none"}</span>}
        {sync.matched.length > 0 && <span>{sync.matched.length} matched known {sync.matched.length === 1 ? "issue" : "issues"} (not refiled)</span>}
        {sync.overCap.length > 0 && <span>{sync.overCap.length} left unfiled (15-per-run cap)</span>}
        {sync.errors.length > 0 && <Tooltip><TooltipTrigger asChild><span className="cursor-help text-destructive underline decoration-dotted">{sync.errors.length} {sync.errors.length === 1 ? "problem" : "problems"}</span></TooltipTrigger><TooltipContent className="max-w-md whitespace-pre-wrap">{sync.errors.join(String.fromCharCode(10))}</TooltipContent></Tooltip>}
        <Hint>Each fixed issue gets a comment with the outcome and evidence links. Nothing is reopened automatically.</Hint>
      </>}
  </div>;
}
