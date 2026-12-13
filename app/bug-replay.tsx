"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Download, Film } from "lucide-react";
import { cn } from "cn";
import type { Bug, Session } from "@/lib/types";
import { reproductionSegments } from "@/lib/replay";
import ImageLoader from "@/components/ui/image-loading";

export function BugReplay({ bug, session }: { bug: Bug; session: Session }) {
  const sourceId = bug.sourceSessionId ?? session.id;
  const [loaded, setLoaded] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [clip, setClip] = useState<{ key: string; url?: string; error?: string } | null>(null);
  const [media, setMedia] = useState<{ key: string; status: "ready" | "error" } | null>(null);
  const source = sourceId === session.id ? session : loaded?.id === sourceId ? loaded : null;
  const segments = source ? reproductionSegments(bug, source) : [];
  const clipKey = JSON.stringify([session.id, bug.id, sourceId, segments]);

  useEffect(() => {
    if (sourceId === session.id) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await fetch(`/api/sessions/${sourceId}`, { signal: controller.signal, cache: "no-store" });
        if (!res.ok) throw new Error("The source worker recording could not be loaded.");
        const data: Session = await res.json();
        if (controller.signal.aborted) return;
        setLoaded(data);
        setError("");
        if (data.status === "running") timer = setTimeout(poll, 1000);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Could not load the recording.");
        if (session.status === "running") timer = setTimeout(poll, 1000);
      }
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [sourceId, session.id, session.status]);

  const hasSegments = segments.length > 0;
  const sourceStatus = source?.status;
  useEffect(() => {
    if (!hasSegments || !sourceStatus || sourceStatus === "running") return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/sessions/${session.id}/bugs/${bug.id}/replay`, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (!response.ok || typeof data.url !== "string") throw new Error(data.error || "The focused reproduction clip could not be prepared.");
        if (!controller.signal.aborted) setClip({ key: clipKey, url: data.url });
      } catch (cause) {
        if (!controller.signal.aborted) setClip({ key: clipKey, error: cause instanceof Error ? cause.message : "Could not prepare the focused clip." });
      }
    })();
    return () => controller.abort();
  }, [session.id, bug.id, sourceStatus, hasSegments, clipKey]);

  const note = (text: string, tone: "muted" | "error" = "muted") => (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex items-start gap-2 rounded-lg border p-4 text-sm", tone === "error" ? "border-destructive/30 bg-destructive/5 text-destructive" : "bg-muted/40 text-muted-foreground")}>
      {tone === "error" ? <AlertCircle className="mt-0.5 size-4 shrink-0" /> : <Film className="mt-0.5 size-4 shrink-0" />}
      <p>{text}</p>
    </div>
  );
  if (error) return note(error, "error");
  if (!source) return <ImageLoader label="Loading the source agent recording…" />;
  if (source.status === "running") return <ImageLoader label="This agent is still testing." description="Its reproduction clip becomes available after recording cleanup." />;
  if (!segments.length) return note("No focused reproduction clip is available for this finding. The original run did not keep usable reproduction boundaries, and full-session recordings are never substituted. Use the screenshot and reported steps, or reproduce the finding in a new run.");
  const current = clip?.key === clipKey ? clip : null;
  if (current?.error) return note(current.error, "error");
  if (!current?.url) return <ImageLoader />;
  const mediaKey = `${clipKey}:${current.url}`;
  const mediaState = media?.key === mediaKey ? media.status : null;
  if (mediaState === "error") return note("The focused reproduction video could not be loaded. Reopen this finding to try again.", "error");

  return (
    <figure aria-busy={mediaState !== "ready"} className="overflow-hidden rounded-lg border bg-card">
      <figcaption className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <Film className="size-3.5" />
        <span>Focused reproduction{bug.sourceWorker ? ` · ${bug.sourceWorker}` : ""} · {segments.reduce((total, part) => total + part.end - part.start, 0).toFixed(1)}s</span>
        <a href={current.url} download className="ml-auto inline-flex items-center gap-1 font-medium text-primary hover:underline"><Download className="size-3.5" />Download clip</a>
      </figcaption>
      <div className="relative overflow-hidden bg-neutral-950">
        <video key={mediaKey} src={current.url} controls autoPlay muted playsInline preload="auto" aria-label={`Issue replay: ${bug.title}`} onLoadedData={() => setMedia({ key: mediaKey, status: "ready" })} onError={() => setMedia({ key: mediaKey, status: "error" })} className="block h-auto max-h-[48vh] w-full object-contain" />
        {mediaState !== "ready" && <ImageLoader label="Loading the bug-only video…" className="absolute inset-0 h-full min-h-0 rounded-none border-0" />}
      </div>
    </figure>
  );
}
