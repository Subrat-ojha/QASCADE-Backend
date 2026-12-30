"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { KNOWLEDGE_LIMITS, type KnowledgeBase } from "@/lib/knowledge-model";
import { lessonDraft, lessonSources, type LessonSource } from "@/lib/reviewed-lessons";
import type { Session } from "@/lib/types";
import { requestJson, useKnowledgeBase, useKnowledgeList } from "./data";

const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function ReviewedLessons({ run }: { run: Session }) {
  const sources = lessonSources(run);
  if (!sources.length) return null;
  return <LessonEditor key={run.id} runId={run.id} sources={sources} />;
}

function LessonEditor({ runId, sources }: { runId: string; sources: LessonSource[] }) {
  const id = useId();
  const list = useKnowledgeList();
  const [target, setTarget] = useState("");
  const creating = target === "new";
  const detail = useKnowledgeBase(creating ? null : target);
  const base = detail.data?.knowledge ?? null;
  const [name, setName] = useState("");
  const [reference, setReference] = useState("");
  const source = sources.find((item) => item.reference === reference);
  const [lesson, setLesson] = useState("");
  const [approvedRevision, setApprovedRevision] = useState<number | null>(null);
  const revision = base?.revision ?? 0;
  const approved = approvedRevision === revision;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = source && lesson.trim() && !list.error && (creating ? name.trim() : base && !detail.error);

  async function save() {
    if (!ready || !source || !approved || busy) return;
    setBusy(true);
    setError("");
    setApprovedRevision(null);
    try {
      const draft = lessonDraft(base, name, runId, source, lesson);
      const { knowledge } = await requestJson<{ knowledge: KnowledgeBase }>(base ? `/api/knowledge/${encodeURIComponent(base.id)}` : "/api/knowledge", {
        method: base ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft),
      });
      toast.success(`Lesson saved to ${knowledge.name} · r${knowledge.revision}`);
      setReference(""); setLesson(""); setName(""); setTarget(knowledge.id);
      await Promise.all([list.refresh(), detail.refresh()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the lesson.");
    } finally { setBusy(false); }
  }

  return <section className="min-w-0 space-y-3 rounded-lg border p-4 text-sm">
    <h3 className="font-semibold">Save a reviewed lesson</h3>
    <p className="text-xs text-muted-foreground">Only your lesson and its run and source reference go into Testing notes. To reuse it, open Knowledge in the next run’s composer and select that knowledge base. This run stays unchanged.</p>
    <fieldset className="grid min-w-0 gap-3" disabled={busy} onChange={() => { setApprovedRevision(null); setError(""); }}>
      <Label htmlFor={`${id}-source`}>Run evidence</Label>
      <select id={`${id}-source`} className={selectClass} value={reference} onChange={(event) => { setReference(event.target.value); setLesson(""); }}>
        <option value="">Select a finding, blocked case or clarification</option>
        {sources.map((item) => <option key={item.reference} value={item.reference}>{item.reference} · {item.title.slice(0, 100)}</option>)}
      </select>
      {source && <div className="max-h-32 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap break-words">
        <p className="font-medium">{source.title}</p>{source.detail && <p>{source.detail}</p>}
      </div>}
      <Label htmlFor={`${id}-lesson`}>Lesson for future runs</Label>
      <Textarea id={`${id}-lesson`} disabled={!source} value={lesson} onChange={(event) => setLesson(event.target.value)} maxLength={KNOWLEDGE_LIMITS.section} placeholder="Describe a verified rule or testing precaution in your own words. Omit credentials and private data." />
      <Label htmlFor={`${id}-target`}>Knowledge base</Label>
      <select id={`${id}-target`} className={selectClass} value={target} disabled={list.loading} onChange={(event) => setTarget(event.target.value)}>
        <option value="">{list.loading ? "Loading knowledge bases…" : "Choose a destination"}</option>
        {list.data?.knowledge.map((item) => <option key={item.id} value={item.id}>{item.name} · r{item.revision}</option>)}
        <option value="new">Create a knowledge base</option>
      </select>
      {creating && <Input aria-label="New knowledge base name" placeholder="New knowledge base name" maxLength={KNOWLEDGE_LIMITS.name} value={name} onChange={(event) => setName(event.target.value)} />}
      {base && <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">Current Testing notes · {base.name} · r{base.revision}</summary>
        <p className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words">{base.sections.qaNotes || "No notes yet."}</p>
      </details>}
    </fieldset>
    <Label className="items-start leading-snug"><Checkbox checked={approved} disabled={!ready || busy} onCheckedChange={(value) => setApprovedRevision(value === true ? revision : null)} />I reviewed this lesson and approve sharing it with the AI on future runs.</Label>
    {(error || list.error || detail.error) && <div role="alert" className="text-xs text-destructive">
      {error || list.error || detail.error} <Button type="button" size="sm" variant="link" disabled={busy} onClick={() => { setApprovedRevision(null); setError(""); void list.refresh(); void detail.refresh(); }}>Reload knowledge</Button>
    </div>}
    <Button type="button" size="sm" disabled={!ready || !approved || busy} onClick={save}>{busy ? "Saving…" : creating ? "Create and save lesson" : "Save to Testing notes"}</Button>
  </section>;
}
