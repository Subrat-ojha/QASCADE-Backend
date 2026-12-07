"use client";

import { ChevronDown, ChevronRight, Copy, ExternalLink, Eye, ListChecks, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import type { TestCase } from "@/lib/types";
import { useSession, useWorkspace } from "./data";
import { artifactUrl, caseRows, countCases, findingHref, formatDate, runHref, runTitle, type CaseRow } from "./format";
import { Badge, ReplayBadge, SeverityBadge, StatusBadge } from "./components/ui/Badge";
import { Button } from "./components/ui/Button";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { Drawer } from "./components/ui/Overlay";
import { Card, EmptyState, PageHeader, Select } from "./components/ui/Primitives";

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
  const [copyResult, setCopyResult] = useState<{ key: string; ok: boolean; message: string } | null>(null);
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
    setCopyResult(null);
    router.replace(`/scenarios?${next}`, { scroll: false });
  }
  function closeDetails() {
    setViewKey(null);
    setCopyResult(null);
    if (params.has("open")) {
      const next = new URLSearchParams(params.toString());
      next.delete("open");
      next.delete("worker");
      router.replace(`/scenarios${next.size ? `?${next}` : ""}`, { scroll: false });
    }
  }
  async function copyCase(test: CaseRow) {
    const key = caseKey(test);
    setCopyResult(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser context.");
      await navigator.clipboard.writeText(`QASCADE recorded test case ${test.id}\n${test.title}\nStatus: ${test.status}\nWorker: ${test.workerName}\nRun: ${test.runId}\n\nNotes:\n${test.notes || "No notes recorded."}\n\nLinked parent report IDs: ${test.bugIds?.join(", ") || "None recorded"}`);
      setCopyResult({ key, ok: true, message: "Recorded case copied." });
    } catch (cause) {
      setCopyResult({ key, ok: false, message: `Could not copy. ${cause instanceof Error ? cause.message : "Check clipboard permissions and try again."}` });
    }
  }

  return (
    <>
      <PageHeader eyebrow={<Badge tone="blue">QASCADE · Recorded ledger</Badge>} title="Test cases" description="Read-only cases recorded by testing workers, grouped by source worker. Statuses and notes are agent-reported observations, not a reusable or independently verified test suite." actions={<Button variant="ai" icon={Plus} onClick={() => router.push("/exploration")}>Start a new run</Button>} />
      <div className="card mt-4 p-3 border-ai-100 space-y-2"><div className="flex flex-wrap items-center gap-3"><label htmlFor="case-ledger-run" className="text-xs font-semibold text-ink-700">Source run</label><Select id="case-ledger-run" className="flex-1 min-w-48" value={runId ?? ""} onChange={(event) => selectRun(event.target.value)}><option value="" disabled>Select a recorded run</option>{runId && !workspace.sessions.some((run) => run.id === runId) && <option value={runId}>{runId}</option>}{workspace.sessions.map((run) => <option key={run.id} value={run.id}>{runTitle(run.prompt)} · {formatDate(run.createdAt)} · {run.caseCounts ? `${run.caseCounts.total} recorded cases` : "Case tracking unavailable"} · {run.id}</option>)}</Select>{session && <Button icon={ExternalLink} onClick={() => router.push(runHref(session.id))}>View source workspace</Button>}</div><p className="text-2xs text-ink-500">Choose a run to inspect its recorded ledger. Older runs without case tracking are explicitly untracked; an empty ledger does not mean tests passed.</p></div>
      {workspace.error && <div className="mt-4"><ErrorState message={workspace.error} onRetry={() => void workspace.refresh()} /></div>}
      {error && <div className="mt-4"><ErrorState message={error} onRetry={() => void refresh()} /></div>}
      {(workspace.loading && !runId) || (loading && !session) ? <LoadingState label="Loading recorded test cases…" /> : !runId && !workspace.error ? <div className="card mt-4"><EmptyState icon={ListChecks} title="No recorded runs yet" body="Start a run to record worker activity and test cases." action={<Button variant="primary" onClick={() => router.push("/exploration")}>Start a new run</Button>} /></div> : session && <>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">{[["Recorded cases", counts?.total], ["Reported passed", counts?.passed], ["Reported failed", counts?.failed], ["Blocked", counts?.blocked]].map(([label, value]) => <div key={label} className="card px-4 py-3 flex items-center justify-between"><span className="text-xs text-ink-500">{label}</span><span className="text-[17px] font-semibold tabular-nums">{value ?? "Untracked"}</span></div>)}</div>
        <div className="flex flex-wrap items-center gap-2 mt-4 mb-3"><div className="relative w-72"><Search className="size-3.5 text-ink-400 absolute left-2.5 top-1/2 -translate-y-1/2" /><input aria-label="Search recorded test cases" className="input pl-8 h-8" placeholder="Search cases, notes or workers" value={q} onChange={(event) => setQ(event.target.value)} /></div><Select aria-label="Source worker" className="w-48" value={worker} onChange={(event) => setWorker(event.target.value)}><option value="all">All workers</option>{workers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Select><Select aria-label="Case status" className="w-40" value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">Any status</option>{STATUSES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select>{(q || status !== "all" || worker !== "all") && <Button size="xs" variant="ghost" onClick={() => { setQ(""); setStatus("all"); setWorker("all"); }}>Clear filters</Button>}<span className="text-xs text-ink-500 ml-auto">{counts ? `${filtered.length} of ${tests.length} recorded cases` : "Case tracking unavailable"}</span></div>
        <div className="space-y-3">
          {!groups.length && <div className="card"><EmptyState icon={ListChecks} title={!counts ? "Case tracking unavailable for this run" : tests.length ? "No recorded cases match" : "No test cases recorded"} body={!counts ? "This older run has no recorded case ledger. Its findings and worker logs remain available; no pass or fail totals can be inferred." : tests.length ? "Clear or adjust the filters to see other cases." : session.status === "running" ? "Workers have not recorded test cases yet. This ledger updates as the run progresses." : "This run saved no cases. This is not a passing result."} action={<Button onClick={() => router.push(runHref(session.id))}>View source workspace</Button>} /></div>}
          {groups.map((group) => {
            const isCollapsed = collapsed[`${session.id}:${group.id}`];
            const failed = group.items.filter((test) => test.status === "failed").length;
            return <Card key={group.id} className="overflow-hidden"><div className="flex items-center gap-3 px-4 h-11 border-b border-line bg-subtle"><button type="button" aria-expanded={!isCollapsed} onClick={() => setCollapsed((current) => ({ ...current, [`${session.id}:${group.id}`]: !isCollapsed }))} className="flex items-center gap-2 text-[13px] font-semibold text-ink-900">{isCollapsed ? <ChevronRight className="size-4 text-ink-400" /> : <ChevronDown className="size-4 text-ink-400" />}{group.name}</button><span className="text-xs text-ink-500">{group.items.length} cases</span>{failed > 0 && <Badge tone="red">{failed} reported failed</Badge>}<span className="ml-auto text-2xs text-ink-400 font-mono truncate">{group.id}</span></div>{!isCollapsed && <div className="overflow-x-auto"><table className="table-base table-fixed min-w-[1200px]"><thead><tr><th className="w-44">ID</th><th>Recorded test case</th><th className="w-40">Worker</th><th className="w-32">Recorded status</th><th className="w-40">Linked findings</th><th className="w-44">Linked evidence</th><th className="w-28 text-right col-actions">Details</th></tr></thead><tbody>{group.items.map((test) => {
              const findings = session.bugs.filter((finding) => test.bugIds?.includes(finding.id));
              return <tr key={caseKey(test)} className="row-link" onClick={() => setViewKey(caseKey(test))}><td className="font-mono text-xs text-ink-500">{test.id}</td><td><button type="button" className="font-medium text-ink-900 text-left hover:underline" onClick={() => setViewKey(caseKey(test))}>{test.title}</button>{test.notes && <div className="text-2xs text-ink-400 truncate">{test.notes}</div>}</td><td className="truncate">{test.workerName}</td><td><StatusBadge status={test.status} /></td><td><div className="flex flex-wrap gap-1">{findings.length ? findings.map((finding) => <Link key={finding.id} href={findingHref(session.id, finding.id)} onClick={(event) => event.stopPropagation()} className="text-xs font-mono text-brand-600 hover:underline">#{finding.id}</Link>) : <span className="text-xs text-ink-400">None recorded</span>}</div></td><td><span className="text-xs text-ink-500">{findings.some((finding) => finding.screenshot || finding.replay?.segments.length) ? `${findings.filter((finding) => finding.screenshot).length} screenshots · ${findings.filter((finding) => finding.replay?.segments.length).length} indexed replays` : "No case artifacts indexed"}</span></td><td className="text-right col-actions"><Button size="xs" variant="ghost" icon={Eye} onClick={(event) => { event.stopPropagation(); setViewKey(caseKey(test)); }}>View</Button></td></tr>;
            })}</tbody></table></div>}</Card>;
          })}
        </div>
      </>}
      <Drawer open={!!viewing} onClose={closeDetails} title={viewing?.title} subtitle={viewing && <span className="flex items-center gap-2 flex-wrap"><span className="font-mono">{viewing.id}</span>·{viewing.workerName}<StatusBadge status={viewing.status} /></span>} footer={viewing && <><Button icon={Copy} onClick={() => void copyCase(viewing)}>Copy recorded case</Button><Button variant="primary" icon={ExternalLink} onClick={() => router.push(runHref(viewing.runId))}>View source workspace</Button></>}>
        {viewing && session && <div className="p-5 space-y-5"><div className="flex items-center gap-2 flex-wrap"><Badge tone="blue">Read-only record</Badge><span className="text-xs text-ink-500">Run started {formatDate(session.createdAt)}</span></div>{copyResult?.key === caseKey(viewing) && <p role={copyResult.ok ? "status" : "alert"} className={`text-xs ${copyResult.ok ? "text-emerald-700" : "text-red-600"}`}>{copyResult.message}</p>}<Section title="Recorded notes"><p className="text-[13px] text-ink-700 whitespace-pre-wrap">{viewing.notes || "No notes were saved for this case."}</p></Section><Section title="Source"><dl className="space-y-2 text-xs text-ink-700"><div>Worker: <span className="font-medium">{viewing.workerName}</span></div><div className="font-mono break-all">{viewing.workerId}</div><div>Parent run: <Link className="text-brand-600 hover:underline" href={runHref(session.id)}>{session.id}</Link></div></dl></Section><Section title="Linked agent-reported findings"><div className="space-y-2">{linkedFindings.length ? linkedFindings.map((finding) => <div key={finding.id} className="rounded-md border border-line p-3"><Link href={findingHref(session.id, finding.id)} className="text-[13px] font-medium text-brand-600 hover:underline">#{finding.id} · {finding.title}</Link><div className="flex items-center flex-wrap gap-2 mt-2"><SeverityBadge severity={finding.severity} /><ReplayBadge bug={finding} runStatus={session.status} />{finding.screenshot && <a href={artifactUrl(finding.sourceSessionId ?? session.id, finding.screenshot)} target="_blank" rel="noreferrer" className="text-xs text-brand-600 hover:underline">Open saved screenshot</a>}</div>{finding.sourceWorker && <div className="mt-2 text-2xs text-ink-500">Source: {finding.sourceWorker}</div>}</div>) : <p className="text-xs text-ink-500">No parent reports are linked to this recorded case. No separate case-level artifacts are indexed.</p>}</div></Section><div className="rounded-md border border-line p-3 text-xs text-ink-500">This ledger records what the worker reported during this run. It does not provide editable test definitions, standalone case execution or regression verification.</div></div>}
      </Drawer>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section><h3 className="text-xs font-semibold text-ink-900 mb-2">{title}</h3>{children}</section>;
}
