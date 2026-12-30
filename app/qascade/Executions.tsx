"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Camera, ChevronRight, Download, Film, PlayCircle, Plus, RotateCcw, Search, Terminal } from "lucide-react";
import { cn } from "cn";
import type { Session, SessionStatus } from "@/lib/types";
import { useSession, useWorkspace } from "./data";
import { artifactUrl, countCases, findingKey, formatCost, formatDate, formatDuration, formatTokens, relativeTime, runCostParts, runHref, runTitle, targetLabel } from "./format";
import RunMedia, { NoAgentSession } from "./RunMedia";
import { StatusBadge } from "./components/ui/Badge";
import { EmptyState, KeyValue, PageHeader } from "./components/ui/Primitives";
import { Drawer } from "./components/ui/Overlay";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type DetailTab = "summary" | "screenshots" | "recording" | "logs";
const statuses: SessionStatus[] = ["running", "complete", "stopped", "error"];

function Count({ value, active }: { value: number; active?: boolean }) {
  return <span className={cn("rounded-full px-1.5 text-[11px] font-semibold tabular-nums", active ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground")}>{value}</span>;
}

export default function Executions() {
  const router = useRouter();
  const params = useSearchParams();
  const workspace = useWorkspace();
  const [tab, setTab] = useState<"all" | SessionStatus>(statuses.includes(params.get("tab") as SessionStatus) ? params.get("tab") as SessionStatus : "all");
  const [query, setQuery] = useState("");
  const [tracking, setTracking] = useState("all");
  const [openId, setOpenId] = useState<string | null>(params.get("open"));
  const [detailTab, setDetailTab] = useState<DetailTab>("summary");
  useEffect(() => { setOpenId(params.get("open")); const status = params.get("tab"); setTab(statuses.includes(status as SessionStatus) ? status as SessionStatus : "all"); }, [params]);
  const counts = { all: workspace.sessions.length, running: 0, complete: 0, stopped: 0, error: 0 };
  for (const session of workspace.sessions) counts[session.status]++;
  const search = query.trim().toLowerCase();
  const rows = workspace.sessions.filter((session) => (tab === "all" || session.status === tab) && (tracking === "all" || (tracking === "tracked" ? !!session.caseCounts : !session.caseCounts)) && (!search || `${session.id} ${session.prompt} ${targetLabel(session.prompt)} ${session.status}`.toLowerCase().includes(search)));
  const open = (id: string) => { setOpenId(id); setDetailTab("summary"); };

  function closeDrawer() {
    setOpenId(null);
    if (params.has("open")) {
      const next = new URLSearchParams(params.toString());
      next.delete("open");
      router.replace(`/executions${next.size ? `?${next}` : ""}`, { scroll: false });
    }
  }

  const stats = [
    { label: "All runs", value: counts.all, tone: "bg-muted-foreground/40" },
    { label: "Running", value: counts.running, tone: "bg-primary" },
    { label: "Completed", value: counts.complete, tone: "bg-emerald-500" },
    { label: "Run errors", value: counts.error, tone: "bg-destructive" },
  ];

  return <>
    <PageHeader title="Executions" description="Every test run with its agent plan, case outcomes and kept evidence." actions={<Button asChild><Link href="/exploration"><Plus />New test run</Link></Button>} />
    <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
      {stats.map((stat) => (
        <div key={stat.label} className="rounded-xl border bg-card px-4 py-3.5 shadow-xs">
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><span className={cn("size-2 rounded-full", stat.tone)} />{stat.label}</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{workspace.loading && !workspace.sessions.length ? "—" : stat.value}</div>
        </div>
      ))}
    </div>
    <Card className="gap-0 overflow-hidden py-0">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Tabs value={tab} onValueChange={(value) => setTab(value as typeof tab)}>
          <TabsList>
            {([["all", "All"], ["running", "Running"], ["complete", "Completed"], ["stopped", "Stopped"], ["error", "Errors"]] as const).map(([value, label]) => (
              <TabsTrigger key={value} value={value} className="gap-1.5">{label}<Count value={counts[value]} active={tab === value} /></TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative w-full sm:w-64"><Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search runs" className="h-8 pl-8" placeholder="Search brief, target or ID" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        <Select value={tracking} onValueChange={setTracking}>
          <SelectTrigger size="sm" className="w-48" aria-label="Case tracking filter"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All case tracking</SelectItem><SelectItem value="tracked">Tracked case outcomes</SelectItem><SelectItem value="legacy">Older / unknown</SelectItem></SelectContent>
        </Select>
        <p className="ml-auto hidden text-xs text-muted-foreground xl:block">Completed describes the run lifecycle, not a pass.</p>
      </div>
      {workspace.error ? <div className="p-4"><ErrorState message={workspace.error} onRetry={workspace.refresh} /></div> : workspace.loading && !workspace.sessions.length ? <div className="space-y-2 p-4">{[0, 1, 2, 3, 4].map((key) => <Skeleton key={key} className="h-12 w-full" />)}</div> : <>
        <Table>
          <TableHeader><TableRow className="bg-muted/40 hover:bg-muted/40"><TableHead className="pl-4">Run</TableHead><TableHead>Status</TableHead><TableHead>Case outcomes</TableHead><TableHead className="text-right">Agents</TableHead><TableHead className="text-right">Findings</TableHead><TableHead className="text-right">Cost</TableHead><TableHead>Started</TableHead><TableHead className="w-10 pr-4" /></TableRow></TableHeader>
          <TableBody>
            {rows.map((session) => (
              <TableRow key={session.id} className="cursor-pointer" onClick={() => open(session.id)}>
                <TableCell className="max-w-[340px] pl-4">
                  <button type="button" className="block w-full text-left outline-none focus-visible:underline" onClick={(event) => { event.stopPropagation(); open(session.id); }}>
                    <span className="block truncate font-medium">{runTitle(session.prompt)}</span>
                    <span className="block truncate text-xs text-muted-foreground"><span className="font-mono">{session.id.slice(0, 12)}</span> · {targetLabel(session.prompt)}</span>
                  </button>
                </TableCell>
                <TableCell><StatusBadge status={session.status} /></TableCell>
                <TableCell className="text-xs">
                  {session.caseCounts ? <>
                    <div className="flex items-center gap-2 tabular-nums"><span className="text-emerald-700 dark:text-emerald-400">{session.caseCounts.passed} passed</span><span className="text-red-700 dark:text-red-400">{session.caseCounts.failed} failed</span></div>
                    <div className="text-muted-foreground tabular-nums">{session.caseCounts.total} total · {session.caseCounts.blocked} blocked · {session.caseCounts.pending + session.caseCounts.running} open</div>
                  </> : <span className="text-muted-foreground">Unknown (older run)</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{session.workerCount}<span className="block text-xs text-muted-foreground">{session.activeWorkers} active</span></TableCell>
                <TableCell className="text-right tabular-nums">{session.bugs}</TableCell>
                <TableCell className="text-right tabular-nums">{session.status === "running" ? <span className="text-muted-foreground">Running</span> : session.cost !== undefined ? formatCost(session.cost) : session.usage ? <span className="text-xs text-muted-foreground">{formatTokens(session.usage.input + session.usage.output)} tokens</span> : <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell className="text-muted-foreground">{relativeTime(session.createdAt)}</TableCell>
                <TableCell className="pr-4"><ChevronRight className="size-4 text-muted-foreground" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!rows.length && <EmptyState icon={PlayCircle} title={workspace.sessions.length ? "No runs match these filters" : "No runs yet"} body={workspace.sessions.length ? "Try another search or status filter." : "Start a test run to see it here."} action={!workspace.sessions.length && <Button asChild><Link href="/exploration">New test run</Link></Button>} />}
      </>}
    </Card>
    <ExecutionDrawer id={openId} tab={detailTab} setTab={setDetailTab} onClose={closeDrawer} />
  </>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section><h3 className="mb-2 text-sm font-semibold">{title}</h3>{children}</section>;
}

function ExecutionDrawer({ id, tab, setTab, onClose }: { id: string | null; tab: DetailTab; setTab: (value: DetailTab) => void; onClose: () => void }) {
  const { session, loading, error, refresh } = useSession(id);
  const counts = session ? countCases(session) : undefined;
  const screenshots = session?.events.filter((event) => event.type === "step" && !!event.screenshot) ?? [];
  const lastEventAt = session?.events.reduce((latest, event) => Math.max(latest, event.at), session.createdAt) ?? 0;
  return <Drawer
    open={id !== null}
    width="w-[760px]"
    onClose={onClose}
    title={session ? runTitle(session.prompt) : "Run details"}
    subtitle={session ? <span className="flex flex-wrap items-center gap-2"><StatusBadge status={session.status} /><span className="font-mono">{session.id}</span>·<span>{formatDate(session.createdAt)}</span></span> : id}
    footer={session ? <><Button variant="outline" asChild><Link href={`/exploration?from=${encodeURIComponent(session.id)}`}><RotateCcw />Reuse brief</Link></Button><Button asChild><Link href={runHref(session.parentId ?? session.id)}>Open live view</Link></Button></> : undefined}
  >
    {loading && !session ? <LoadingState label="Loading run details…" /> : error ? <div className="p-5"><ErrorState message={error} onRetry={refresh} /></div> : session ? <>
      <div className="sticky top-0 z-10 border-b bg-background px-5 py-2.5">
        <Tabs value={tab} onValueChange={(value) => setTab(value as DetailTab)}>
          <TabsList>
            <TabsTrigger value="summary">Details</TabsTrigger>
            <TabsTrigger value="screenshots" className="gap-1.5"><Camera />Screenshots<Count value={screenshots.length} active={tab === "screenshots"} /></TabsTrigger>
            <TabsTrigger value="recording"><Film />Recordings</TabsTrigger>
            <TabsTrigger value="logs" className="gap-1.5"><Terminal />Activity<Count value={session.events.length} active={tab === "logs"} /></TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="p-5">
        {tab === "summary" && <div className="space-y-6">
          <dl className="grid grid-cols-2 gap-4 rounded-lg border bg-muted/30 p-4 md:grid-cols-3">
            <KeyValue label="Target">{targetLabel(session.prompt)}</KeyValue>
            <KeyValue label="Status"><StatusBadge status={session.status} /></KeyValue>
            <KeyValue label="Agents">{session.workers?.length ?? "Single browser (older run)"}</KeyValue>
            <KeyValue label="Tracked cases">{counts?.total ?? "Unknown"}</KeyValue>
            <KeyValue label="Passed / failed">{counts ? `${counts.passed} / ${counts.failed}` : "Unknown"}</KeyValue>
            <KeyValue label="Findings">{session.bugs.length}</KeyValue>
            <KeyValue label="Activity span">{formatDuration((lastEventAt - session.createdAt) / 1000)}</KeyValue>
            <KeyValue label="Blocked / open">{counts ? `${counts.blocked} / ${counts.pending + counts.running}` : "Unknown"}</KeyValue>
            <KeyValue label="Not applicable">{counts?.not_applicable ?? "Unknown"}</KeyValue>
            {!session.parentId && <RunCostValues session={session} />}
          </dl>
          <Section title="Testing brief"><p className="rounded-lg border bg-card p-3 text-sm break-words whitespace-pre-wrap text-muted-foreground">{session.prompt}</p></Section>
          {session.summary && <Section title="Summary"><p className="text-sm break-words whitespace-pre-wrap text-muted-foreground">{session.summary}</p></Section>}
          {session.workers && <Section title="Agents">
            {session.workers.length ? <ul className="space-y-2">{session.workers.map((worker) => (
              <li key={worker.id} className="rounded-lg border bg-card p-3">
                <div className="flex items-center gap-2"><span className="flex-1 text-sm font-medium">{worker.name}</span><StatusBadge status={worker.status} /></div>
                {worker.scope && <p className="mt-2 text-xs whitespace-pre-wrap text-muted-foreground">{worker.scope}</p>}
                <p className="mt-2 text-xs text-muted-foreground">{worker.testCases.length} cases · {worker.bugs} findings</p>
                {worker.summary && <p className="mt-2 text-xs whitespace-pre-wrap text-muted-foreground">{worker.summary}</p>}
                {worker.hasSession && <div className="mt-2 flex gap-1"><Button variant="ghost" size="xs" onClick={() => setTab("recording")}><Film />Recordings</Button>{worker.status !== "running" && <Button variant="ghost" size="xs" asChild><a href={artifactUrl(worker.id, "report.md")} download><Download />Agent report</a></Button>}</div>}
              </li>
            ))}</ul> : <p className="text-sm text-muted-foreground">{session.status === "running" ? "The agent plan is being prepared." : "No agents were planned."}</p>}
          </Section>}
          {session.status !== "running" && <Button variant="outline" asChild><a href={artifactUrl(session.id, "report.md")} download><Download />Download Markdown report</a></Button>}
          <p className="text-xs text-muted-foreground">A completed case is not a pass result. Findings need evidence review.</p>
        </div>}
        {tab === "screenshots" && (screenshots.length ? <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{screenshots.map((event, index) => event.type === "step" && event.screenshot ? (
          <figure key={`${event.at}-${index}`} className="overflow-hidden rounded-lg border bg-card">
            <a href={artifactUrl(event.workerId ?? session.id, event.screenshot)} target="_blank" rel="noreferrer"><img src={artifactUrl(event.workerId ?? session.id, event.screenshot)} alt={event.label} loading="lazy" className="h-40 w-full bg-muted object-contain" /></a>
            <figcaption className="border-t px-3 py-2 text-xs"><span className="block truncate font-medium">{event.label}</span><span className="text-muted-foreground">{event.workerName ?? session.workerName ?? "Session"} · {formatDate(event.at)}</span></figcaption>
          </figure>
        ) : null)}</div> : <EmptyState icon={Camera} title="No screenshots recorded" body="Only screenshots attached to recorded steps are shown." />)}
        {tab === "recording" && <ExecutionRecordings session={session} />}
        {tab === "logs" && (session.events.length ? (
          <div className="space-y-3 overflow-x-auto rounded-lg bg-neutral-950 p-4 font-mono text-xs leading-relaxed">
            {session.events.map((event, index) => (
              <div key={`${event.at}-${index}`}>
                <div className="flex gap-3 text-neutral-500"><span>{formatDate(event.at)}</span><span>{event.workerName ?? event.workerId ?? "Session"}</span><span className={event.type === "error" ? "text-red-400" : event.type === "guidance" ? "text-violet-400" : "text-sky-400"}>{event.type}</span></div>
                <div className={event.type === "error" ? "break-words whitespace-pre-wrap text-red-300" : "break-words whitespace-pre-wrap text-neutral-200"}>{event.type === "message" || event.type === "error" ? event.text : event.type === "guidance" ? `You: ${event.text}` : event.type === "step" ? `${event.label}${event.detail ? `\n${event.detail}` : ""}` : event.type === "trace" ? `${event.phase.toUpperCase()} · ${event.status}: ${event.text}${event.detail ? `\n${event.detail}` : ""}${event.durationMs !== undefined ? `\nDuration: ${event.durationMs} ms` : ""}${event.usage ? `\nTokens: ${event.usage.input} in / ${event.usage.output} out` : ""}` : <Link href={`/bugs/${encodeURIComponent(session.parentId ?? session.id)}/${event.bugId}`} className="text-blue-300 hover:underline">Reported finding {findingKey(session.parentId ?? session.id, event.bugId)}</Link>}</div>
              </div>
            ))}
          </div>
        ) : <EmptyState icon={Terminal} title="No activity recorded" />)}
      </div>
    </> : null}
  </Drawer>;
}

function ExecutionRecordings({ session }: { session: Session }) {
  const [selection, setSelection] = useState({ sessionId: session.id, workerId: "" });
  const workers = session.workers;
  const selectedId = selection.sessionId === session.id ? selection.workerId : "";
  const worker = workers?.find((item) => item.id === selectedId) ?? workers?.find((item) => item.hasSession) ?? workers?.[0];
  const child = useSession(worker?.hasSession ? worker.id : null);
  return <div className="space-y-3">
    {!!workers?.length && <div className="grid gap-2">
      <Label>Agent recording</Label>
      <Select value={worker?.id ?? ""} onValueChange={(value) => setSelection({ sessionId: session.id, workerId: value })}>
        <SelectTrigger className="w-full" aria-label="Agent recording"><SelectValue /></SelectTrigger>
        <SelectContent>{workers.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}<span className="text-muted-foreground">· {item.status}</span></SelectItem>)}</SelectContent>
      </Select>
    </div>}
    {session.videos.length > 0 && <>{workers && <h3 className="text-sm font-medium">Initial site inspection</h3>}<RunMedia session={session} /></>}
    {workers?.length === 0 ? session.videos.length === 0 && <EmptyState icon={Film} title={session.status === "running" ? "Agent plan pending" : "No agent recordings"} />
      : worker && !worker.hasSession ? <NoAgentSession run={session} />
      : workers ? child.error ? <ErrorState message={child.error} onRetry={child.refresh} /> : child.session ? <RunMedia key={child.session.id} session={child.session} /> : <LoadingState label="Loading agent recording…" />
      : session.videos.length === 0 && <RunMedia session={session} />}
  </div>;
}

/** Estimated model cost of a top-level run, shown once it has ended. */
function RunCostValues({ session }: { session: Session }) {
  const { usage, cost, perAgent } = runCostParts(session);
  if (session.status === "running") return <KeyValue label="Estimated cost">Shown when the run ends</KeyValue>;
  return <>
    <KeyValue label="Estimated cost">{!usage ? "No model usage recorded" : cost !== undefined ? formatCost(cost) : "Prices not set"}</KeyValue>
    <KeyValue label="Tokens in / out">{usage ? `${formatTokens(usage.input)} / ${formatTokens(usage.output)}` : "Unknown"}</KeyValue>
    <KeyValue label={perAgent !== undefined ? "Cost per agent" : "Model calls"}>{perAgent !== undefined ? formatCost(perAgent) : usage?.calls ?? "Unknown"}</KeyValue>
  </>;
}
