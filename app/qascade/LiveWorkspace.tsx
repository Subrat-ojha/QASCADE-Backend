"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Bug, Layers, Radar, Square } from "lucide-react";
import { stopRun, useSession, useWorkspace } from "./data";
import { countCases, findingHref, runTitle, targetLabel } from "./format";
import RunMedia from "./RunMedia";
import SessionLog from "./SessionLog";
import { AiIcon } from "./components/ui/AiIcon";
import { SeverityBadge, StatusBadge } from "./components/ui/Badge";
import { Button } from "./components/ui/Button";
import { EmptyState, ProgressBar, Select } from "./components/ui/Primitives";
import { Modal } from "./components/ui/Overlay";
import { ErrorState, LoadingState } from "./components/ui/Feedback";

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
  const child = useSession(worker && worker.status !== "queued" ? worker.id : null);
  const media = workers ? child.session : run;
  const [stopOpen, setStopOpen] = useState(false);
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
  if (!run) return <div className="h-full min-h-[480px] flex items-center justify-center p-6"><div className="card max-w-md w-full">{requested.loading || parent.loading || workspace.loading ? <LoadingState label="Loading workspace…" /> : workspace.error ? <ErrorState message={workspace.error} onRetry={workspace.refresh} /> : <EmptyState icon={Radar} title="No exploration selected" body="Start a browser exploration or open a session from your history." action={<Button variant="ai" onClick={() => router.push("/exploration")}>New exploration</Button>} />}</div></div>;

  const counts = countCases(run);
  const resolved = counts ? counts.passed + counts.failed + counts.blocked + counts.not_applicable : 0;
  const stopping = stopState?.id === run.id && !stopState.error && run.status === "running";

  return <div className="h-full flex flex-col min-h-0">
    <div className="relative z-10 shrink-0 min-h-12 border-b border-line bg-surface px-4 py-2 flex flex-wrap items-center gap-3"><AiIcon className="size-5 text-ai-600" /><span className="text-[13px] font-semibold text-ink-900 truncate max-w-[220px]">{runTitle(run.prompt)}</span><StatusBadge status={run.status} /><div className="flex-1 min-w-[140px] max-w-sm flex items-center gap-3">{counts ? <><ProgressBar value={counts.total ? resolved / counts.total * 100 : 0} tone="ai" className="flex-1" /><span className="text-2xs text-ink-500 tabular-nums whitespace-nowrap">{resolved}/{counts.total} cases resolved</span></> : <span className="text-2xs text-ink-500">Legacy case tracking unknown</span>}</div><span className="text-2xs text-ink-500" title="The planner chooses the number of workers from the brief; this is not a fixed count.">{workers ? `${workers.filter((item) => item.status === "running").length} active / ${workers.length} planned workers` : "Recorded session"}</span><div className="flex items-center gap-2 ml-auto"><Button size="sm" onClick={() => router.push(`/exploration?from=${encodeURIComponent(run.id)}`)}>Reuse brief</Button>{run.status === "running" && <Button variant="danger" icon={Square} loading={stopping} disabled={stopping} onClick={() => setStopOpen(true)}>{stopping ? "Stopping…" : "Stop"}</Button>}</div></div>
    {stopState?.id === run.id && <div role="status" className={`px-4 py-2 text-xs border-b border-line ${stopState.error ? "text-red-600 bg-red-50" : "text-amber-700 bg-amber-50"}`}>{stopState.error ? <>{stopState.error} <button type="button" className="underline ml-2" onClick={stop}>Retry stop request</button></> : run.status === "running" ? stopState.phase === "requesting" ? "Sending stop request…" : "Stop requested. Workers are closing browsers and finalizing available evidence; the session is still running until cleanup finishes." : "Session ended. Available evidence and reported findings have been retained."}</div>}
    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[400px_minmax(0,1fr)] xl:grid-cols-[440px_minmax(0,1fr)] overflow-y-auto lg:overflow-hidden">
        <section className="min-h-[480px] lg:min-h-0 flex flex-col border-r border-line bg-surface order-last lg:order-none"><SessionLog run={run} worker={worker} media={media} logsLoading={Boolean(worker && worker.status !== "queued" && child.loading)} counts={counts} onStopRequest={() => setStopOpen(true)} /></section>
      <section className="min-h-0 flex flex-col"><div className="shrink-0 min-h-11 px-4 py-2 flex flex-wrap items-center gap-3 border-b border-line bg-surface"><Layers className="size-3.5 text-ink-500" />{workers?.length ? <><label className="sr-only" htmlFor="worker-selection">Select worker</label><Select id="worker-selection" className="min-w-0 max-w-sm flex-1" value={selectedWorkerId ?? ""} onChange={(event) => setSelection({ runId: run.id, workerId: event.target.value, follow: false })}>{workers.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.status}</option>)}</Select><label className="flex items-center gap-1.5 text-xs text-ink-500"><input type="checkbox" checked={follow} onChange={(event) => setSelection({ runId: run.id, workerId: selectedWorkerId ?? null, follow: event.target.checked })} />Follow active worker</label></> : <span className="text-xs text-ink-500">{workers ? "Worker plan pending" : run.workerName ?? "Recorded browser session"}</span>}<span className="ml-auto text-2xs text-ink-500">Target: {targetLabel(run.prompt)}</span></div>
        <div className="flex-1 min-h-[420px] p-4 overflow-auto scroll-thin space-y-4">{worker && <div className="card p-3"><div className="flex gap-2 items-center"><span className="font-medium text-xs text-ink-900">{worker.name}</span><StatusBadge status={worker.status} /><span className="ml-auto text-2xs text-ink-500">{worker.testCases.length} cases · {worker.bugs} reported findings</span></div>{worker.scope && <p className="text-xs text-ink-500 mt-2 whitespace-pre-wrap">{worker.scope}</p>}{worker.summary && <p className="text-xs text-ink-500 mt-2 whitespace-pre-wrap">{worker.summary}</p>}</div>}
          <div className="min-h-[360px] max-w-[1100px] mx-auto">{workers?.length === 0 ? <div className="card min-h-[360px] flex items-center justify-center"><EmptyState icon={Layers} title={run.status === "running" ? "Planning specialist workers" : "No workers were planned"} body="A browser preview is available only after a worker starts." /></div> : worker?.status === "queued" ? <div className="card min-h-[360px] flex items-center justify-center"><EmptyState icon={Radar} title="Worker queued" body="This worker is waiting for an execution slot. Its browser has not started." /></div> : child.error && workers ? <ErrorState message={child.error} onRetry={child.refresh} /> : media ? <RunMedia key={media.id} session={media} /> : <LoadingState label="Loading worker browser session…" />}</div>
          <div className="card overflow-hidden"><div className="px-4 py-3 border-b border-line flex items-center gap-2"><Bug className="size-4 text-ink-500" /><h2 className="text-[13px] font-semibold text-ink-900">Reported findings</h2><span className="text-xs text-ink-400">{run.bugs.length}</span><Link className="ml-auto text-xs text-brand-700 flex items-center gap-1" href="/bugs">All findings <ArrowRight className="size-3" /></Link></div>{!run.bugs.length ? <EmptyState icon={Bug} title="No reported findings" body="An empty finding list does not establish that the target is defect-free." /> : <ul>{run.bugs.map((bug) => <li key={bug.id}><Link href={findingHref(run.id, bug.id)} className="flex gap-3 items-center px-4 py-3 border-b border-line last:border-0 hover:bg-subtle"><span className="font-mono text-xs text-ink-400">#{bug.id}</span><span className="min-w-0 flex-1"><span className="text-[13px] text-ink-900 font-medium block truncate">{bug.title}</span><span className="text-2xs text-ink-400">{bug.sourceWorker ?? "Session finding"}</span></span><SeverityBadge severity={bug.severity} /></Link></li>)}</ul>}</div>
        </div>
      </section>
    </div>
    <Modal open={stopOpen} onClose={() => setStopOpen(false)} title="Stop exploration?" description="Request cancellation of this session and its active workers. Browser cleanup and evidence finalization may take a moment." footer={<><Button onClick={() => setStopOpen(false)}>Keep running</Button><Button variant="danger" icon={Square} onClick={stop}>Request stop</Button></>}><p className="text-[13px] text-ink-700">{run.bugs.length} reported findings are retained. Cases without a final result are not treated as passed.</p></Modal>
  </div>;
}
