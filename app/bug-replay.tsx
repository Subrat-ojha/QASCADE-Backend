"use client";

import { useEffect, useState } from "react";
import type { Bug, Session } from "@/lib/types";
import { reproductionSegments } from "@/lib/replay";

export function BugReplay({ bug, session }: { bug: Bug; session: Session }) {
  const sourceId = bug.sourceSessionId ?? session.id;
  const [loaded, setLoaded] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [clip, setClip] = useState<{ key: string; url?: string; error?: string } | null>(null);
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

  if (error) return <p role="alert" className="p-4 text-red-600">{error}</p>;
  if (!source) return <p className="p-4 text-foreground/60">Loading the source worker recording…</p>;
  if (source.status === "running") return <p className="p-4 text-foreground/60">This worker is still testing. Its reproduction clip becomes available after recording cleanup.</p>;
  if (!segments.length) return <p className="p-4 text-foreground/60">No focused reproduction clip is available for this finding. The original run did not retain usable reproduction boundaries. Full-session and unrelated context recordings are not shown here. Use the screenshot and reported steps, or reproduce the finding in a new run.</p>;
  const current = clip?.key === clipKey ? clip : null;
  if (current?.error) return <p role="alert" className="p-4 text-red-600">{current.error}</p>;
  if (!current?.url) return <p role="status" className="p-4 text-foreground/60">Preparing the bug-only reproduction clip…</p>;

  return (
    <figure className="overflow-hidden rounded-lg border border-foreground/15">
      <figcaption className="flex flex-wrap items-center gap-2 border-b border-foreground/10 px-3 py-2 text-xs text-foreground/60">
        <span>Focused reproduction{bug.sourceWorker ? ` · ${bug.sourceWorker}` : ""} · {segments.reduce((total, part) => total + part.end - part.start, 0).toFixed(1)}s</span>
        <a href={current.url} download className="ml-auto underline">Download issue clip</a>
      </figcaption>
      <video key={current.url} src={current.url} controls autoPlay muted playsInline aria-label={`Issue replay: ${bug.title}`} className="block max-h-[40vh] w-full" />
    </figure>
  );
}
