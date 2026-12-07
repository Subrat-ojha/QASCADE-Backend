"use client";

import { useEffect, useState } from "react";
import { Film, Loader2, Monitor } from "lucide-react";
import type { Session } from "@/lib/types";
import { artifactUrl, targetLabel } from "./format";
import { EmptyState, Select } from "./components/ui/Primitives";

export default function RunMedia({ session }: { session: Session }) {
  const [frame, setFrame] = useState<{ id: string; url: string } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [selection, setSelection] = useState({ id: session.id, index: 0 });
  const [failedVideo, setFailedVideo] = useState<string | null>(null);
  const index = selection.id === session.id ? Math.min(selection.index, Math.max(0, session.videos.length - 1)) : 0;
  const video = session.videos[index];
  const videoUrl = video ? artifactUrl(session.id, video) : null;

  useEffect(() => {
    setFrame(null);
    setUnavailable(false);
    if (session.status !== "running") return;
    const controller = new AbortController();
    let timer: number | undefined;
    let objectUrl: string | null = null;
    async function poll() {
      try {
        const response = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/live`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Frame unavailable");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        const next = URL.createObjectURL(blob);
        const previous = objectUrl;
        objectUrl = next;
        setFrame({ id: session.id, url: next });
        setUnavailable(false);
        if (previous) URL.revokeObjectURL(previous);
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, 400);
      }
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [session.id, session.status]);

  const liveFrame = frame?.id === session.id ? frame.url : null;
  return (
    <div className="rounded-lg border border-line bg-surface shadow-card overflow-hidden flex flex-col h-full min-h-[320px]">
      <div className="h-8 shrink-0 flex items-center gap-2 px-3 bg-subtle border-b border-line">
        <div className="flex gap-1.5" aria-hidden="true"><span className="size-2.5 rounded-full bg-[#FF5F57]" /><span className="size-2.5 rounded-full bg-[#FEBC2E]" /><span className="size-2.5 rounded-full bg-[#28C840]" /></div>
        <div className="flex-1 mx-2 h-5 rounded bg-surface border border-line px-2 flex items-center text-2xs font-mono text-ink-500 truncate">Target: {targetLabel(session.prompt)}</div>
        <span className="text-2xs text-ink-500">{session.status === "running" ? "Browser frames" : "Recording"}</span>
      </div>
      {session.status === "running" ? (
        <div className="relative flex-1 min-h-[280px] bg-navy-950 flex items-center justify-center">
          {liveFrame ? <img src={liveFrame} alt="Latest captured worker browser frame" className="w-full h-full max-h-[70vh] object-contain" /> : <div className="text-center p-6 text-slate-300 text-xs"><Loader2 className="size-5 mx-auto mb-3 animate-spin" />{unavailable ? "Browser frames are temporarily unavailable. Waiting for the next capture…" : "Starting browser capture…"}</div>}
          {liveFrame && unavailable && <div role="status" className="absolute bottom-2 inset-x-2 rounded bg-navy-950/90 p-2 text-xs text-amber-200">Capture temporarily unavailable. Showing the last received frame.</div>}
        </div>
      ) : videoUrl ? (
        <div className="flex-1 flex flex-col min-h-0 bg-navy-950">
          <div className="p-2 bg-surface border-b border-line flex items-center gap-2"><Film className="size-3.5 text-ink-500" /><label className="text-xs text-ink-500" htmlFor={`recording-${session.id}`}>Recorded tab</label><Select id={`recording-${session.id}`} className="flex-1" value={index} onChange={(event) => setSelection({ id: session.id, index: Number(event.target.value) })}>{session.videos.map((name, i) => <option key={name} value={i}>Tab {i + 1} · {name}</option>)}</Select><a href={videoUrl} download className="text-xs text-brand-700">Download</a></div>
          <video key={videoUrl} controls preload="metadata" src={videoUrl} className="w-full flex-1 min-h-[240px] max-h-[70vh]" onError={() => setFailedVideo(videoUrl)} />
          {failedVideo === videoUrl && <p role="status" className="p-3 text-xs text-amber-200">This recording could not be loaded. The file may be unavailable or incomplete.</p>}
        </div>
      ) : <div className="flex-1 flex items-center justify-center"><EmptyState icon={Monitor} title="No recording available" body="This session has no finalized browser video." /></div>}
    </div>
  );
}
