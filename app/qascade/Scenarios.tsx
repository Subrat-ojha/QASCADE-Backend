"use client";

import { ChevronDown, Copy, ExternalLink, ListChecks, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import type { TestCase } from "@/lib/types";
import { useSession, useWorkspace } from "./data";
import { artifactUrl, caseRows, countCases, findingHref, findingKey, formatDate, runHref, runTitle, type CaseRow } from "./format";
import { Badge, ReplayBadge, SeverityBadge, StatusBadge } from "./components/ui/Badge";
import { ErrorState } from "./components/ui/Feedback";
import { Drawer } from "./components/ui/Overlay";
import { EmptyState, PageHeader } from "./components/ui/Primitives";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const STATUSES: { value: TestCase["status"]; label: string }[] = [
  { value: "pending", label: "Pending" }, { value: "running", label: "Running" },
  { value: "passed", label: "Passed" }, { value: "failed", label: "Failed" },
  { value: "blocked", label: "Blocked" }, { value: "not_applicable", label: "Not applicable" },
];
const statusRank: Record<TestCase["status"], number> = { failed: 0, blocked: 1, running: 2, pending: 3, passed: 4, not_applicable: 5 };
const caseKey = (test: CaseRow) => `${test.runId}:${test.workerId}:${test.id}`;

export default function Scenarios() {
  const workspace = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [worker, setWorker] = useState("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [viewKey, setViewKey] = useState<string | null>(null);
  const latestTracked = workspace.sessions.reduce<(typeof workspace.sessions)[number] | null>((latest, run) => run.caseCounts !== undefined && (!latest || run.createdAt > latest.createdAt) ? run : latest, null);
  const latest = workspace.sessions.reduce<(typeof workspace.sessions)[number] | null>((previous, run) => !previous || run.createdAt > previous.createdAt ? run : previous, null);
  const runId = params.get("session") || latestTracked?.id || latest?.id || null;
  const { session, loading, error, refresh } = useSession(runId);
  const tests = useMemo(() => session ? caseRows(session) : [], [session]);
  const counts = session ? countCases(session) : undefined;
  const workers = useMemo(() => Array.from(new Map(tests.map((test) => [test.workerId, test.workerName]))), [tests]);
  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return tests.filter((test) => (worker === "all" || test.workerId === worker) && (status === "all" || test.status === status) && (!query || `${test.id} ${test.title} ${test.notes ?? ""} ${test.workerName}`.toLowerCase().includes(query))).sort((a, b) => statusRank[a.status] - statusRank[b.status]);
  }, [tests, q, worker, status]);
  const groups = workers.map(([id, name]) => ({ id, name, items: filtered.filter((test) => test.workerId === id) })).filter((group) => group.items.length);
  const viewing = tests.find((test) => viewKey ? caseKey(test) === viewKey : test.id === params.get("open") && (!params.get("worker") || test.workerId === params.get("worker"))) ?? null;
  const linkedFindings = viewing ? session?.bugs.filter((finding) => viewing.bugIds?.includes(finding.id)) ?? [] : [];

  function selectRun(id: string) {
    const next = new URLSearchParams(params.toString());
    next.set("session", id);
    next.delete("open");
    next.delete("worker");
    setWorker("all");
    setViewKey(null);
    router.replace(`/scenarios?${next}`, { scroll: false });
  }
  function closeDetails() {
    setViewKey(null);
    if (params.has("open")) {
      const next = new URLSearchParams(params.toString());
      next.delete("open");
      next.delete("worker");
      router.replace(`/scenarios${next.size ? `?${next}` : ""}`, { scroll: false });
    }
  }
  async function copyCase(test: CaseRow) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser context.");
      await navigator.clipboard.writeText(`QASCADE recorded test case ${test.id}\n${test.title}\nStatus: ${test.status}\nWorker: ${test.workerName}\nRun: ${test.runId}\n\nNotes:\n${test.notes || "No notes recorded."}\n\nLinked findings: ${test.bugIds?.map((id) => findingKey(test.runId, id)).join(", ") || "None recorded"}`);
      toast.success("Case copied");
    } catch (cause) {
      toast.error("Could not copy", { description: cause instanceof Error ? cause.message : "Check clipboard permissions and try again." });
    }
  }

  const anyFilter = q || status !== "all" || worker !== "all";
  const stats: [string, number | undefined, string][] = [["Recorded cases", counts?.total, "bg-muted-foreground/40"], ["Passed", counts?.passed, "bg-emerald-500"], ["Failed", counts?.failed, "bg-red-500"], ["Blocked", counts?.blocked, "bg-amber-500"]];

  return (
    <>
      <PageHeader title="Test cases" description="Recorded agent observations, grouped by run. Promote a case into a regression suite as a draft, then review its actions and expected outcome before enabling it." actions={<><Button variant="outline" asChild><Link href={runId ? `/regression-suites?from=${encodeURIComponent(runId)}` : "/regression-suites"}>Regression suites</Link></Button><Button asChild><Link href="/exploration"><Plus />New test run</Link></Button></>} />
      <Card className="flex-row flex-wrap items-center gap-3 px-4 py-3">
        <span className="text-sm font-medium">Run</span>
        <Select value={runId ?? undefined} onValueChange={selectRun}>
          <SelectTrigger className="min-w-56 flex-1" aria-label="Source run"><SelectValue placeholder="Select a recorded run" /></SelectTrigger>
          <SelectContent>
            {runId && !workspace.sessions.some((run) => run.id === runId) && <SelectItem value={runId}>{runId}</SelectItem>}
            {workspace.sessions.map((run) => <SelectItem key={run.id} value={run.id}><span className="truncate">{runTitle(run.prompt)}</span><span className="text-muted-foreground">· {formatDate(run.createdAt)} · {run.caseCounts ? `${run.caseCounts.total} cases` : "untracked"}</span></SelectItem>)}
          </SelectContent>
        </Select>
        {session && <Button variant="outline" asChild><Link href={runHref(session.id)}><ExternalLink />Open run</Link></Button>}
        <p className="basis-full text-xs text-muted-foreground">Older runs without case tracking are shown as untracked; an empty list does not mean tests passed.</p>
      </Card>
      {workspace.error && <div className="mt-4"><ErrorState message={workspace.error} onRetry={() => void workspace.refresh()} /></div>}
      {error && <div className="mt-4"><ErrorState message={error} onRetry={() => void refresh()} /></div>}
      {(workspace.loading && !runId) || (loading && !session) ? <div className="mt-4 space-y-3"><div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((key) => <Skeleton key={key} className="h-[76px] rounded-xl" />)}</div><Skeleton className="h-72 rounded-xl" /></div>
        : !runId && !workspace.error ? <Card className="mt-4"><EmptyState icon={ListChecks} title="No recorded runs yet" body="Start a run to record agent activity and test cases." action={<Button asChild><Link href="/exploration">New test run</Link></Button>} /></Card>
        : session && <>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {stats.map(([label, value, tone]) => (
            <div key={label} className="rounded-xl border bg-card px-4 py-3.5 shadow-xs">
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><span className={cn("size-2 rounded-full", tone)} />{label}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{value ?? <span className="text-base text-muted-foreground">Untracked</span>}</div>
            </div>
          ))}
        </div>
        <div className="mt-4 mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72"><Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search recorded test cases" className="h-8 pl-8" placeholder="Search cases, notes or agents" value={q} onChange={(event) => setQ(event.target.value)} /></div>
          <Select value={worker} onValueChange={setWorker}>
            <SelectTrigger size="sm" className="w-48" aria-label="Agent"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">All agents</SelectItem>{workers.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger size="sm" className="w-40" aria-label="Case status"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">Any status</SelectItem>{STATUSES.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
          </Select>
          {anyFilter && <Button size="sm" variant="ghost" onClick={() => { setQ(""); setStatus("all"); setWorker("all"); }}><X />Clear</Button>}
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">{counts ? `${filtered.length} of ${tests.length} cases` : "Case tracking unavailable"}</span>
        </div>
        <div className="space-y-3">
          {!groups.length && <Card><EmptyState icon={ListChecks} title={!counts ? "Case tracking unavailable for this run" : tests.length ? "No cases match" : "No test cases recorded"} body={!counts ? "This older run has no recorded cases. Its findings and agent logs are still available; no pass or fail totals can be inferred." : tests.length ? "Clear or adjust the filters to see other cases." : session.status === "running" ? "Agents have not recorded test cases yet. This list updates as the run progresses." : "This run saved no cases. That is not a passing result."} action={<Button variant="outline" asChild><Link href={runHref(session.id)}>Open run</Link></Button>} /></Card>}
          {groups.map((group) => {
            const groupKey = `${session.id}:${group.id}`;
            const isCollapsed = collapsed[groupKey];
            const failed = group.items.filter((test) => test.status === "failed").length;
            return (
              <Card key={group.id} className="gap-0 overflow-hidden py-0">
                <Collapsible open={!isCollapsed} onOpenChange={(next) => setCollapsed((current) => ({ ...current, [groupKey]: !next }))}>
                  <div className="flex h-12 items-center gap-3 border-b bg-muted/40 px-3">
                    <CollapsibleTrigger asChild><Button variant="ghost" size="sm" className="gap-2 font-semibold"><ChevronDown className={cn("text-muted-foreground transition-transform", isCollapsed && "-rotate-90")} />{group.name}</Button></CollapsibleTrigger>
                    <span className="text-xs text-muted-foreground">{group.items.length} {group.items.length === 1 ? "case" : "cases"}</span>
                    {failed > 0 && <Badge tone="red">{failed} failed</Badge>}
                    <span className="ml-auto hidden truncate font-mono text-xs text-muted-foreground sm:inline">{group.id}</span>
                  </div>
                  <CollapsibleContent>
                    <Table className="min-w-[960px] table-fixed">
                      <TableHeader><TableRow className="hover:bg-transparent"><TableHead className="w-40 pl-4">ID</TableHead><TableHead>Test case</TableHead><TableHead className="w-32">Status</TableHead><TableHead className="w-36">Findings</TableHead><TableHead className="w-52 pr-4">Evidence</TableHead></TableRow></TableHeader>
                      <TableBody>{group.items.map((test) => {
                        const findings = session.bugs.filter((finding) => test.bugIds?.includes(finding.id));
                        return (
                          <TableRow key={caseKey(test)} className="cursor-pointer" onClick={() => setViewKey(caseKey(test))}>
                            <TableCell className="truncate pl-4 font-mono text-xs text-muted-foreground">{test.id}</TableCell>
                            <TableCell><button type="button" className="block max-w-full truncate text-left font-medium hover:underline" onClick={(event) => { event.stopPropagation(); setViewKey(caseKey(test)); }}>{test.title}</button>{test.notes && <div className="truncate text-xs text-muted-foreground">{test.notes}</div>}</TableCell>
                            <TableCell><StatusBadge status={test.status} /></TableCell>
                            <TableCell><div className="flex flex-wrap gap-1.5">{findings.length ? findings.map((finding) => <Link key={finding.id} href={findingHref(session.id, finding.id)} onClick={(event) => event.stopPropagation()} className="font-mono text-xs font-medium text-primary hover:underline">{findingKey(session.id, finding.id)}</Link>) : <span className="text-xs text-muted-foreground">None</span>}</div></TableCell>
                            <TableCell className="pr-4 text-xs text-muted-foreground">{findings.some((finding) => finding.screenshot || finding.replay?.segments.length) ? `${findings.filter((finding) => finding.screenshot).length} screenshots · ${findings.filter((finding) => finding.replay?.segments.length).length} clips` : "No artifacts linked"}</TableCell>
                          </TableRow>
                        );
                      })}</TableBody>
                    </Table>
                  </CollapsibleContent>
                </Collapsible>
              </Card>
            );
          })}
        </div>
      </>}
      <Drawer open={!!viewing} onClose={closeDetails} title={viewing?.title} subtitle={viewing && <span className="flex flex-wrap items-center gap-2"><StatusBadge status={viewing.status} /><span className="font-mono">{viewing.id}</span>·<span>{viewing.workerName}</span></span>} footer={viewing && <><Button variant="outline" onClick={() => void copyCase(viewing)}><Copy />Copy case</Button><Button variant="outline" asChild><Link href={`/regression-suites?${new URLSearchParams({ from: viewing.runId, worker: viewing.workerId, case: viewing.id })}`}><Plus />Save to suite</Link></Button><Button asChild><Link href={runHref(viewing.runId)}><ExternalLink />Open run</Link></Button></>}>
        {viewing && session && <div className="space-y-6 p-5">
          <div className="flex flex-wrap items-center gap-2"><Badge tone="blue">Read-only record</Badge><span className="text-xs text-muted-foreground">Run started {formatDate(session.createdAt)}</span></div>
          <Section title="Notes"><p className="rounded-lg border bg-card p-3 text-sm whitespace-pre-wrap text-muted-foreground">{viewing.notes || "No notes were saved for this case."}</p></Section>
          <Section title="Source"><dl className="space-y-1.5 text-sm"><div>Agent: <span className="font-medium">{viewing.workerName}</span></div><div className="font-mono text-xs break-all text-muted-foreground">{viewing.workerId}</div><div>Parent run: <Link className="font-mono text-xs text-primary hover:underline" href={runHref(session.id)}>{session.id}</Link></div></dl></Section>
          <Section title="Linked findings"><div className="space-y-2">{linkedFindings.length ? linkedFindings.map((finding) => (
            <div key={finding.id} className="rounded-lg border bg-card p-3">
              <Link href={findingHref(session.id, finding.id)} className="text-sm font-medium text-primary hover:underline">{findingKey(session.id, finding.id)} · {finding.title}</Link>
              <div className="mt-2 flex flex-wrap items-center gap-2"><SeverityBadge severity={finding.severity} /><ReplayBadge bug={finding} runStatus={session.status} />{finding.screenshot && <a href={artifactUrl(finding.sourceSessionId ?? session.id, finding.screenshot)} target="_blank" rel="noreferrer" className="text-xs font-medium text-primary hover:underline">Screenshot</a>}</div>
              {finding.sourceWorker && <div className="mt-2 text-xs text-muted-foreground">Source: {finding.sourceWorker}</div>}
            </div>
          )) : <p className="text-sm text-muted-foreground">No findings are linked to this case, and no case-level artifacts are indexed.</p>}</div></Section>
          <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">This is an immutable observation from a past run, not an editable test definition. Save it to a regression suite as a draft candidate; review repeatable actions and expected outcomes before enabling it. The historical result is never copied as a new pass.</p>
        </div>}
      </Drawer>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section><h3 className="mb-2 text-sm font-semibold">{title}</h3>{children}</section>;
}
