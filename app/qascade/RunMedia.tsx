"use client";

import { useEffect, useState } from "react";
import { Download, Film, Loader2, Monitor } from "lucide-react";
import { cn } from "cn";
import type { Session } from "@/lib/types";
import { artifactUrl, targetLabel } from "./format";
import { EmptyState } from "./components/ui/Primitives";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function NoAgentSession({ run }: { run: Session }) {
  const review = run.strategy?.review;
  if (run.status === "running") {
    return review === "waiting"
      ? <EmptyState icon={Monitor} title="Waiting for your approval" body="Open Review & approve to start testing. Only the initial site inspection has run." />
      : <EmptyState icon={Monitor} title="Agent queued" body="The browser preview will appear when this agent starts." />;
  }
  if (review === "expired" || review === "waiting") {
    return <EmptyState icon={Monitor} title={review === "expired" ? "Approval time expired" : "Run ended before approval was confirmed"} body="No test agents started. Choose Reuse brief to start a new run." />;
  }
  return <EmptyState icon={Monitor} title="No agent session recorded" body="There is no browser preview or recording for this agent." />;
}

/** `fill` sizes the preview to its parent's height instead of the media's natural height. */
export default function RunMedia({ session, fill = false }: { session: Session; fill?: boolean }) {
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
  const running = session.status === "running";
  return (
    <div className={cn("flex h-full flex-col overflow-hidden rounded-xl border bg-card shadow-sm", fill ? "min-h-0" : "min-h-[320px]")}>
      {/* Browser chrome: target and capture state. */}
      <div className="flex h-9 shrink-0 items-center gap-2 border-b bg-muted/50 px-3">
        <div className="flex gap-1.5" aria-hidden="true"><span className="size-2.5 rounded-full bg-[#FF5F57]" /><span className="size-2.5 rounded-full bg-[#FEBC2E]" /><span className="size-2.5 rounded-full bg-[#28C840]" /></div>
        <div className="mx-2 flex h-6 min-w-0 flex-1 items-center truncate rounded-md border bg-background px-2.5 font-mono text-xs text-muted-foreground">{targetLabel(session.prompt)}</div>
        {running
          ? <span className="flex items-center gap-1.5 text-xs font-medium text-primary"><span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" /><span className="relative inline-flex size-2 rounded-full bg-primary" /></span>Live</span>
          : <span className="text-xs text-muted-foreground">Recording</span>}
      </div>
      {running ? (
        <div className={cn("relative flex flex-1 items-center justify-center bg-neutral-950", fill ? "min-h-0" : "min-h-[280px]")}>
          {liveFrame ? <img src={liveFrame} alt="Latest captured agent browser frame" className={fill ? "absolute inset-0 size-full object-contain" : "h-full max-h-[70vh] w-full object-contain"} /> : <div className="p-6 text-center text-xs text-neutral-400"><Loader2 className="mx-auto mb-3 size-5 animate-spin" />{unavailable ? "Browser frames are temporarily unavailable. Waiting for the next capture…" : "Starting browser capture…"}</div>}
          {liveFrame && unavailable && <div role="status" className="absolute inset-x-2 bottom-2 rounded-md bg-neutral-950/90 p-2 text-xs text-amber-200">Capture temporarily unavailable. Showing the last received frame.</div>}
        </div>
      ) : videoUrl ? (
        <div className="flex min-h-0 flex-1 flex-col bg-neutral-950">
          <div className="flex items-center gap-2 border-b bg-card px-3 py-2">
            <Film className="size-4 text-muted-foreground" />
            <Select value={String(index)} onValueChange={(value) => setSelection({ id: session.id, index: Number(value) })}>
              <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label="Recorded tab"><SelectValue /></SelectTrigger>
              <SelectContent>{session.videos.map((name, i) => <SelectItem key={name} value={String(i)}>Tab {i + 1} · {name}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="outline" size="sm" asChild><a href={videoUrl} download><Download />Download</a></Button>
          </div>
          {fill
            ? <div className="relative min-h-0 flex-1"><video key={videoUrl} controls preload="metadata" src={videoUrl} className="absolute inset-0 size-full object-contain" onError={() => setFailedVideo(videoUrl)} /></div>
            : <video key={videoUrl} controls preload="metadata" src={videoUrl} className="max-h-[70vh] min-h-[240px] w-full flex-1" onError={() => setFailedVideo(videoUrl)} />}
          {failedVideo === videoUrl && <p role="status" className="p-3 text-xs text-amber-200">This recording could not be loaded. The file may be unavailable or incomplete.</p>}
        </div>
      ) : <div className="flex flex-1 items-center justify-center"><EmptyState icon={Monitor} title="No recording available" body="This session has no finalized browser video." /></div>}
    </div>
  );
}
