"use client";

import { ArrowLeft, Camera, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Copy, Download, ExternalLink, Film, Globe, ListOrdered, PanelsTopLeft, XCircle } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { BugReplay } from "@/app/bug-replay";
import { useSession } from "./data";
import { artifactUrl, caseRows, findingHref, formatDate, runHref, runTitle } from "./format";
import { Badge, ReplayBadge, SeverityBadge, StatusBadge } from "./components/ui/Badge";
import { Button } from "./components/ui/Button";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { Card, CardHeader, EmptyState, KeyValue, Tabs } from "./components/ui/Primitives";

type EvidenceTab = "screenshot" | "recording" | "both";

export default function BugDetail() {
  const { sessionId, bugId } = useParams<{ sessionId: string; bugId: string }>();
  const { session, loading, error, refresh } = useSession(sessionId);
  const router = useRouter();
  const [tab, setTab] = useState<EvidenceTab>("recording");
  const [copyResult, setCopyResult] = useState<{ ok: boolean; message: string } | null>(null);
  const numericId = /^\d+$/.test(bugId) && Number.isSafeInteger(Number(bugId)) ? Number(bugId) : null;
  const bug = numericId === null ? undefined : session?.bugs.find((finding) => finding.id === numericId);

  if (loading && !session) return <LoadingState label="Loading finding and source report…" />;
  if (error) return <ErrorState message={error} onRetry={() => void refresh()} />;
  if (!session || !bug) return <div className="card"><EmptyState icon={CircleAlert} title="Finding not found" body="This report ID does not exist in the selected run. Findings are identified by both their parent run and numeric report ID." action={<Button onClick={() => router.push(`/bugs?session=${encodeURIComponent(sessionId)}`)}>Back to parent reports</Button>} /></div>;

  const sourceId = bug.sourceSessionId ?? session.id;
  const screenshot = bug.screenshot ? artifactUrl(sourceId, bug.screenshot) : null;
  const index = session.bugs.findIndex((finding) => finding.id === bug.id);
  const relatedCases = caseRows(session).filter((test) => test.bugIds?.includes(bug.id));
  const reportedAt = session.events.find((event) => event.type === "bug" && event.bugId === bug.id)?.at;
  const reportsHref = `/bugs?session=${encodeURIComponent(session.id)}`;
  async function copy(text: string, label: string) {
    setCopyResult(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser context.");
      await navigator.clipboard.writeText(text);
      setCopyResult({ ok: true, message: `${label} copied.` });
    } catch (cause) {
      setCopyResult({ ok: false, message: `Could not copy. ${cause instanceof Error ? cause.message : "Check clipboard permissions and try again."}` });
    }
  }
  const reportText = `QASCADE agent-reported finding #${bug.id}\n${bug.title}\nSeverity: ${bug.severity}\nParent run: ${session.id}\nSource worker: ${bug.sourceWorker ?? "Not recorded"}\nSource session: ${sourceId}\nURL: ${bug.url}\n\n${bug.description}\n\nExpected: ${bug.expected}\nActual: ${bug.actual}\n\nSteps:\n${bug.steps.map((step, position) => `${position + 1}. ${step}`).join("\n")}`;
  const screenshotPanel = screenshot ? <figure><a href={screenshot} target="_blank" rel="noreferrer" className="block rounded-md border border-line overflow-hidden bg-subtle"><img src={screenshot} alt={`Recorded screenshot for ${bug.title}`} className="w-full h-auto" /></a><figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2 text-2xs text-ink-500"><span>Saved screenshot · {bug.screenshot}</span><a href={screenshot} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">Open full-size image</a><a href={screenshot} download={bug.screenshot} className="inline-flex items-center gap-1 text-brand-600 hover:underline"><Download className="size-3" />Download</a></figcaption></figure> : <EmptyState icon={Camera} title="No screenshot saved" body="This finding has no screenshot artifact attached. Check the recording or source run for other evidence." />;

  return (
    <>
      <div className="flex items-center justify-between mb-3 gap-3">
        <div className="flex items-center gap-1.5 text-xs text-ink-500"><Link href={reportsHref} className="inline-flex items-center gap-1 hover:text-ink-900"><ArrowLeft className="size-3.5" />Parent reports</Link><ChevronRight className="size-3" /><span className="font-mono text-ink-900">#{bug.id}</span></div>
        <div className="flex items-center gap-1"><Button size="xs" variant="ghost" icon={ChevronLeft} disabled={index <= 0} onClick={() => router.push(findingHref(session.id, session.bugs[index - 1].id))}>Prev</Button><span className="text-2xs text-ink-400 tabular-nums">{index + 1} / {session.bugs.length}</span><Button size="xs" variant="ghost" iconRight={ChevronRight} disabled={index >= session.bugs.length - 1} onClick={() => router.push(findingHref(session.id, session.bugs[index + 1].id))}>Next</Button></div>
      </div>
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0"><div className="flex items-center gap-2 flex-wrap"><span className="font-mono text-xs text-ink-500">#{bug.id}</span><SeverityBadge severity={bug.severity} /><Badge tone="blue">Agent-reported</Badge><ReplayBadge bug={bug} runStatus={session.status} /></div><h1 className="mt-2 text-xl font-semibold tracking-tight text-ink-900">{bug.title}</h1><div className="mt-1 text-xs text-ink-500">{runTitle(session.prompt)} · {bug.sourceWorker ?? "Source worker not recorded"}{reportedAt ? ` · reported ${formatDate(reportedAt)}` : ""}</div></div>
          <div className="flex items-center gap-2 flex-wrap"><Button icon={Copy} onClick={() => void copy(reportText, "Report")}>Copy report</Button><Button variant="primary" icon={ExternalLink} onClick={() => router.push(runHref(session.id))}>Open parent run</Button></div>
        </div>
        {copyResult && <p role={copyResult.ok ? "status" : "alert"} className={`mt-3 text-xs ${copyResult.ok ? "text-emerald-700" : "text-red-600"}`}>{copyResult.message}</p>}
      </div>
      <div className="card mt-4 overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr]">
          <div className="p-5"><div className="flex items-center gap-3"><div className="size-10 rounded-lg flex items-center justify-center shrink-0 bg-brand-50 text-brand-600"><CircleAlert className="size-5" /></div><div><div className="text-2xs font-semibold uppercase tracking-wide text-ink-400">Report status</div><div className="text-[15px] font-semibold text-ink-900">Agent observation · not independently verified</div></div></div><p className="mt-3 text-[13px] text-ink-700 leading-relaxed">The description, severity and reproduction steps below were reported by the testing agent. A recording provides captured context, not independent confirmation that the issue reproduces.</p></div>
          <div className="border-t lg:border-t-0 lg:border-l border-line bg-subtle p-5"><div className="text-2xs font-semibold uppercase tracking-wide text-ink-400 mb-3">Recorded provenance</div><dl className="grid grid-cols-2 gap-4"><KeyValue label="Parent run"><Link href={runHref(session.id)} className="font-mono text-xs text-brand-600 break-all hover:underline">{session.id}</Link></KeyValue><KeyValue label="Run status"><StatusBadge status={session.status} /></KeyValue><KeyValue label="Run started">{formatDate(session.createdAt)}</KeyValue><KeyValue label="Source session"><Link href={runHref(sourceId)} className="font-mono text-xs text-brand-600 break-all hover:underline">{sourceId}</Link></KeyValue></dl></div>
        </div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-4 mt-4">
        <div className="space-y-4 min-w-0">
          <Card><CardHeader title="Description" /><div className="p-4"><p className="text-[13px] leading-relaxed text-ink-700 whitespace-pre-wrap">{bug.description || "No description recorded."}</p><div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4"><div className="rounded-md border border-emerald-200 bg-emerald-50/50 p-3"><div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800"><CheckCircle2 className="size-3.5" />Expected behaviour</div><p className="mt-1.5 text-[13px] text-ink-700 leading-relaxed whitespace-pre-wrap">{bug.expected || "Not recorded."}</p></div><div className="rounded-md border border-red-200 bg-red-50/50 p-3"><div className="flex items-center gap-1.5 text-xs font-semibold text-red-700"><XCircle className="size-3.5" />Actual behaviour</div><p className="mt-1.5 text-[13px] text-ink-700 leading-relaxed whitespace-pre-wrap">{bug.actual || "Not recorded."}</p></div></div></div></Card>
          <Card><CardHeader title="Agent-reported reproduction steps" icon={ListOrdered} actions={bug.steps.length ? <Button size="xs" variant="ghost" icon={Copy} onClick={() => void copy(bug.steps.map((step, position) => `${position + 1}. ${step}`).join("\n"), "Steps")}>Copy</Button> : undefined} /><ol className="p-4 space-y-2">{bug.steps.map((step, position) => <li key={position} className="flex gap-3 text-[13px] text-ink-700"><span className="size-5 rounded bg-slate-100 text-2xs font-semibold text-ink-500 flex items-center justify-center shrink-0 mt-px">{position + 1}</span><span>{step}</span></li>)}{!bug.steps.length && <li className="text-xs text-ink-500">No reproduction steps recorded.</li>}</ol></Card>
          <Card className="overflow-hidden"><div className="px-4 scroll-mt-20" id="bug-evidence"><Tabs value={tab} onChange={setTab} tabs={[{ value: "screenshot", label: <span className="flex items-center gap-1.5"><Camera className="size-3.5" />Screenshot</span> }, { value: "recording", label: <span className="flex items-center gap-1.5"><Film className="size-3.5" />Recording</span> }, { value: "both", label: <span className="flex items-center gap-1.5"><PanelsTopLeft className="size-3.5" />Side by side</span> }]} /></div><div className="p-4">{tab === "screenshot" && screenshotPanel}{tab === "recording" && <BugReplay key={`${session.id}:${bug.id}`} bug={bug} session={session} />}{tab === "both" && <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start"><div className="min-w-0">{screenshotPanel}</div><div className="min-w-0"><BugReplay key={`${session.id}:${bug.id}`} bug={bug} session={session} /></div></div>}</div></Card>
        </div>
        <div className="space-y-4">
          <Card><CardHeader title="Details" /><dl className="p-4 grid grid-cols-2 gap-4"><KeyValue label="Severity"><SeverityBadge severity={bug.severity} /></KeyValue><KeyValue label="Source worker">{bug.sourceWorker ?? "Not recorded"}</KeyValue><div className="col-span-2"><KeyValue label="Tested URL"><span className="inline-flex items-start gap-1 font-mono text-xs break-all"><Globe className="size-3 text-ink-400 shrink-0 mt-0.5" />{bug.url || "Not recorded"}</span></KeyValue></div><div className="col-span-2"><KeyValue label="Source session"><Link href={runHref(sourceId)} className="font-mono text-xs text-brand-600 break-all hover:underline">{sourceId}</Link></KeyValue></div><KeyValue label="Screenshot">{bug.screenshot ? "Saved artifact" : "Not attached"}</KeyValue><KeyValue label="Recording"><ReplayBadge bug={bug} runStatus={session.status} /></KeyValue></dl></Card>
          <Card><CardHeader title="Linked recorded test cases" icon={ListOrdered} /><div className="p-4 space-y-2">{relatedCases.length ? relatedCases.map((test) => <Link key={`${test.workerId}:${test.id}`} href={`/scenarios?session=${encodeURIComponent(session.id)}&worker=${encodeURIComponent(test.workerId)}&open=${encodeURIComponent(test.id)}`} className="block rounded-md border border-line p-3 hover:border-slate-300"><div className="flex items-center justify-between gap-2"><span className="font-mono text-xs text-ink-500">{test.id}</span><StatusBadge status={test.status} /></div><div className="mt-1 text-[13px] font-medium text-ink-900">{test.title}</div><div className="mt-1 text-2xs text-ink-500">{test.workerName}</div></Link>) : <p className="text-xs text-ink-500">No recorded test case links to this report. This is not a claim about regression coverage.</p>}</div></Card>
          <Card><CardHeader title="Evidence scope" /><div className="p-4 space-y-2.5 text-xs text-ink-700"><p>Only artifacts actually saved by the source worker are shown.</p><p>No independent reproduction history, network trace or root-cause analysis is recorded with this finding.</p><p>Exact duplicate consolidation can leave overlapping reports; review the parent run for context.</p><Link href={reportsHref} className="inline-flex items-center gap-1 text-brand-600 hover:underline"><ArrowLeft className="size-3.5" />Back to parent reports</Link></div></Card>
        </div>
      </div>
    </>
  );
}
