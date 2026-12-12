"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen, FileUp, FolderUp, Loader2, Plus, Save, Search, Trash2, X } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { importKnowledgeFiles, KNOWLEDGE_LIMITS, KNOWLEDGE_SECTIONS, emptySections, renderKnowledge, type KnowledgeBase, type KnowledgeRequirement, type KnowledgeSectionKey } from "@/lib/knowledge-model";
import { requestJson, useKnowledgeBase, useKnowledgeList } from "./data";
import { formatDate } from "./format";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

type Draft = Pick<KnowledgeBase, "name" | "description" | "appUrl" | "sections" | "requirements">;
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const draftOf = (knowledge: KnowledgeBase): Draft => ({ name: knowledge.name, description: knowledge.description, appUrl: knowledge.appUrl, sections: { ...emptySections(), ...knowledge.sections }, requirements: knowledge.requirements.map((item) => ({ ...item })) });
const count = (value: number) => value.toLocaleString("en-US");

/** Next ID after the last one: REQ-CHK-009 → REQ-CHK-010, else REQ-001. */
function nextRequirementId(existing: KnowledgeRequirement[]): string {
  const taken = new Set(existing.map((item) => item.id.toLowerCase()));
  const match = /^(.*?)(\d+)$/.exec(existing.at(-1)?.id ?? "");
  const prefix = match ? match[1] : "REQ-";
  let number = match ? Number(match[2]) + 1 : 1;
  const width = match ? match[2].length : 3;
  while (taken.has(`${prefix}${String(number).padStart(width, "0")}`.toLowerCase())) number++;
  return `${prefix}${String(number).padStart(width, "0")}`;
}

export default function Knowledge() {
  const router = useRouter();
  const params = useSearchParams();
  const list = useKnowledgeList();
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const dirty = useRef(false);
  const items = useMemo(() => list.data?.knowledge ?? [], [list.data]);
  const selectedId = params.get("kb") ?? items[0]?.id ?? null;
  const detail = useKnowledgeBase(selectedId);
  const visible = items.filter((item) => `${item.name} ${item.description} ${item.appUrl}`.toLowerCase().includes(search.toLowerCase()));
  const leaveOk = () => !dirty.current || window.confirm("Discard unsaved changes to this knowledge base?");

  return <div className="mx-auto w-full max-w-7xl space-y-6 p-4 md:p-8">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><BookOpen className="size-6" />Knowledge</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">Tell the agents how each application should behave: a requirements register, business rules, workflows, roles and test data. Attach a knowledge base to a test run and the agents plan against your requirement IDs and judge results against your rules instead of guessing.</p>
      </div>
      <Button onClick={() => { if (leaveOk()) setCreating(true); }}><Plus />New knowledge base</Button>
    </header>
    {list.error ? <ErrorState message={list.error} onRetry={list.refresh} /> : list.loading ? <LoadingState label="Loading knowledge bases…" /> : <div className="grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <Card className="min-w-0"><CardContent className="space-y-4 pt-5">
        <div className="relative"><Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" /><Input aria-label="Search knowledge bases" className="pl-8" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search knowledge" /></div>
        <nav aria-label="Knowledge bases" className="space-y-2">{visible.map((item) => <Link key={item.id} href={`/knowledge?kb=${encodeURIComponent(item.id)}`} onClick={(event) => { if (item.id !== selectedId && !leaveOk()) event.preventDefault(); }} className={cn("block rounded-md border p-3 text-sm transition-colors", item.id === selectedId ? "border-primary bg-primary/5" : "hover:bg-muted")}>
          <span className="block font-medium break-words">{item.name}</span>
          <span className="mt-1 block text-xs text-muted-foreground">{item.requirementCount} requirements · {item.filledSections}/{KNOWLEDGE_SECTIONS.length} sections · r{item.revision}</span>
          {item.appUrl && <span className="mt-1 block truncate text-xs text-muted-foreground">{item.appUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>}
        </Link>)}</nav>
        {!visible.length && <p className="text-sm text-muted-foreground">{items.length ? "No knowledge bases match." : "No knowledge bases yet."}</p>}
      </CardContent></Card>
      <div className="min-w-0">{detail.error ? <ErrorState message={detail.error} onRetry={detail.refresh} />
        : selectedId && !detail.data ? <LoadingState label="Loading knowledge base…" />
        : detail.data ? <Editor key={`${detail.data.knowledge.id}:${detail.data.knowledge.revision}`} knowledge={detail.data.knowledge} onDirty={(value) => { dirty.current = value; }}
            onSaved={async () => { dirty.current = false; await Promise.all([list.refresh(), detail.refresh()]); }}
            onDeleted={async () => { dirty.current = false; await list.refresh(); router.replace("/knowledge"); }} />
        : <Card><CardContent className="space-y-3 py-10">
            <BookOpen className="size-7 text-muted-foreground" />
            <h2 className="text-lg font-semibold">Give the agents your application knowledge</h2>
            <p className="max-w-xl text-sm text-muted-foreground">Create one knowledge base per application. Write it here, or import an existing folder of Markdown files such as application-map.md, business-rules.md, workflow-map.md and requirements.md.</p>
            <Button onClick={() => setCreating(true)}><Plus />Create your first knowledge base</Button>
          </CardContent></Card>}
      </div>
    </div>}
    {creating && <CreateKnowledge onClose={() => setCreating(false)} onCreated={async (knowledge) => { setCreating(false); await list.refresh(); router.push(`/knowledge?kb=${encodeURIComponent(knowledge.id)}`); }} />}
  </div>;
}

function CreateKnowledge({ onClose, onCreated }: { onClose: () => void; onCreated: (knowledge: KnowledgeBase) => Promise<void> }) {
  const [name, setName] = useState("");
  const [appUrl, setAppUrl] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const value = await requestJson<{ knowledge: KnowledgeBase }>("/api/knowledge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, appUrl, description, sections: {}, requirements: [] }) });
      toast.success("Knowledge base created. Add requirements and rules, or import Markdown files.");
      await onCreated(value.knowledge);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not create the knowledge base."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent>
    <DialogHeader><DialogTitle>New knowledge base</DialogTitle><DialogDescription>One knowledge base per application you test. You can fill it in or import Markdown files next.</DialogDescription></DialogHeader>
    <form onSubmit={create} className="space-y-4">
      <div className="grid gap-2"><Label htmlFor="kb-create-name">Name</Label><Input id="kb-create-name" required autoFocus maxLength={KNOWLEDGE_LIMITS.name} value={name} onChange={(event) => setName(event.target.value)} placeholder="Brightleaf Home store" /></div>
      <div className="grid gap-2"><Label htmlFor="kb-create-url">Application URL <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="kb-create-url" value={appUrl} onChange={(event) => setAppUrl(event.target.value)} placeholder="https://brightleaf.example.com" /></div>
      <div className="grid gap-2"><Label htmlFor="kb-create-description">Description <span className="font-normal text-muted-foreground">(optional)</span></Label><Textarea id="kb-create-description" rows={2} maxLength={KNOWLEDGE_LIMITS.description} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What the application does and who uses it." /></div>
      {error && <ErrorState message={error} />}
      <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create"}</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>;
}

function Editor({ knowledge, onDirty, onSaved, onDeleted }: { knowledge: KnowledgeBase; onDirty: (dirty: boolean) => void; onSaved: () => Promise<void>; onDeleted: () => Promise<void> }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(knowledge));
  const [tab, setTab] = useState("requirements");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(knowledge));
  const size = renderKnowledge({ ...draft, revision: knowledge.revision }).length;

  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => { folderInput.current?.setAttribute("webkitdirectory", ""); }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (patch: Partial<Draft>) => { setDraft((current) => ({ ...current, ...patch })); setError(null); };
  const setSection = (key: KnowledgeSectionKey, value: string) => setDraft((current) => ({ ...current, sections: { ...current.sections, [key]: value } }));
  const setRequirement = (index: number, patch: Partial<KnowledgeRequirement>) => setDraft((current) => ({ ...current, requirements: current.requirements.map((item, at) => at === index ? { ...item, ...patch } : item) }));
  const addRequirement = () => setDraft((current) => ({ ...current, requirements: [...current.requirements, { id: nextRequirementId(current.requirements), text: "", source: "", status: "draft", priority: "medium" }] }));
  const removeRequirement = (index: number) => setDraft((current) => ({ ...current, requirements: current.requirements.filter((_, at) => at !== index) }));

  async function importFiles(list: FileList | null) {
    if (!list?.length) return;
    const files = await Promise.all([...list].filter((file) => file.size <= 512 * 1024).map(async (file) => ({ name: file.webkitRelativePath || file.name, text: await file.text() })));
    const result = importKnowledgeFiles(files);
    if (!result.imported.length) { toast.error("No knowledge files found. Import Markdown (.md) or text files."); return; }
    setDraft((current) => {
      const sections = { ...current.sections };
      for (const [key, body] of Object.entries(result.sections) as [KnowledgeSectionKey, string][]) sections[key] = sections[key].trim() ? `${sections[key].trim()}\n\n${body}` : body;
      const taken = new Set(current.requirements.map((item) => item.id.toLowerCase()));
      const fresh = result.requirements.filter((item) => !taken.has(item.id.toLowerCase()) && taken.add(item.id.toLowerCase()));
      return { ...current, sections, requirements: [...current.requirements, ...fresh] };
    });
    toast.success(`Imported ${result.imported.length} ${result.imported.length === 1 ? "file" : "files"}${result.requirements.length ? ` and ${result.requirements.length} requirements` : ""}. Review, then save.`, {
      description: result.skipped.length ? `Skipped ${result.skipped.join(", ")} (not used by QASCADE agents).` : undefined,
    });
  }

  async function save() {
    setBusy(true); setError(null);
    try {
      await requestJson(`/api/knowledge/${encodeURIComponent(knowledge.id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...draft, revision: knowledge.revision }) });
      toast.success("Knowledge base saved. New runs use this revision.");
      await onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the knowledge base."); }
    finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true); setError(null);
    try {
      await requestJson(`/api/knowledge/${encodeURIComponent(knowledge.id)}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: knowledge.revision }) });
      toast.success("Knowledge base deleted. Past runs keep the copy they used.");
      setDeleting(false);
      await onDeleted();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not delete the knowledge base."); setDeleting(false); }
    finally { setBusy(false); }
  }

  const over = size > KNOWLEDGE_LIMITS.total;
  return <div className="space-y-5">
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="break-words">{knowledge.name}</CardTitle>
            <CardDescription className="mt-2">Revision {knowledge.revision} · updated {formatDate(knowledge.updatedAt)}{dirty && <Badge variant="outline" className="ml-2 border-amber-500/50 text-amber-700 dark:text-amber-400">Unsaved changes</Badge>}</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={busy}><FileUp />Import files</Button>
            <Button variant="outline" size="sm" onClick={() => folderInput.current?.click()} disabled={busy}><FolderUp />Import folder</Button>
            <Button size="sm" onClick={save} disabled={busy || !dirty || over}>{busy ? <Loader2 className="animate-spin" /> : <Save />}Save</Button>
            <Button variant="ghost" size="sm" onClick={() => setDeleting(true)} disabled={busy} aria-label="Delete knowledge base"><Trash2 /></Button>
          </div>
          <input ref={fileInput} type="file" multiple accept=".md,.markdown,.txt,text/markdown,text/plain" className="sr-only" onChange={(event) => { void importFiles(event.target.files); event.target.value = ""; }} />
          <input ref={folderInput} type="file" multiple className="sr-only" onChange={(event) => { void importFiles(event.target.files); event.target.value = ""; }} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="kb-name">Name</Label><Input id="kb-name" maxLength={KNOWLEDGE_LIMITS.name} value={draft.name} onChange={(event) => update({ name: event.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="kb-url">Application URL <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="kb-url" value={draft.appUrl} onChange={(event) => update({ appUrl: event.target.value })} placeholder="https://app.example.com" /></div>
          <div className="grid gap-1.5 md:col-span-2"><Label htmlFor="kb-description">Description <span className="font-normal text-muted-foreground">(optional)</span></Label><Textarea id="kb-description" rows={2} maxLength={KNOWLEDGE_LIMITS.description} value={draft.description} onChange={(event) => update({ description: event.target.value })} placeholder="What the application does and who uses it." /></div>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground"><span>Size given to the agents</span><span className={cn("tabular-nums", over && "font-medium text-destructive")}>{count(size)} / {count(KNOWLEDGE_LIMITS.total)} characters</span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full", over ? "bg-destructive" : "bg-primary")} style={{ width: `${Math.min(100, size / KNOWLEDGE_LIMITS.total * 100)}%` }} /></div>
          <p className="text-xs text-muted-foreground">Never store passwords or tokens here: everything is shared with the AI model. Add test accounts in the run&apos;s Test account panel.</p>
        </div>
        {error && <ErrorState message={error} />}
      </CardContent>
    </Card>

    <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="w-full flex-wrap justify-start gap-1 group-data-[orientation=horizontal]/tabs:h-auto">
        <TabsTrigger value="requirements" className="h-8 flex-none">Requirements<Badge variant="secondary" className="ml-1.5 tabular-nums">{draft.requirements.length}</Badge></TabsTrigger>
        {KNOWLEDGE_SECTIONS.map((section) => <TabsTrigger key={section.key} value={section.key} className="h-8 flex-none">{section.title}{draft.sections[section.key].trim() && <span className="ml-1.5 size-1.5 rounded-full bg-emerald-500" aria-label="filled" />}</TabsTrigger>)}
      </TabsList>

      <TabsContent value="requirements">
        <Card>
          <CardHeader><CardTitle>Requirements register</CardTitle><CardDescription>The traceable oracle. The planner names test cases after these IDs and agents cite them in results. Draft requirements are still checked, but findings against them are marked as draft.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            {!draft.requirements.length && <p className="text-sm text-muted-foreground">No requirements yet. Add them one by one, or import a requirements.md file with a table of ID, Requirement, Source, Status and Priority.</p>}
            {draft.requirements.map((item, index) => <div key={index} className="grid gap-2 rounded-md border p-3 md:grid-cols-[140px_minmax(0,1fr)_150px_110px_110px_auto] md:items-start">
              <Input aria-label="Requirement ID" className="font-mono text-xs" maxLength={40} value={item.id} onChange={(event) => setRequirement(index, { id: event.target.value.trim() })} />
              <Textarea aria-label={`Requirement ${item.id}`} rows={2} className="min-h-9" maxLength={KNOWLEDGE_LIMITS.requirementText} value={item.text} onChange={(event) => setRequirement(index, { text: event.target.value })} placeholder="A shopper can apply one valid discount code; the subtotal drops by the code's percentage." />
              <Input aria-label="Source" maxLength={KNOWLEDGE_LIMITS.requirementSource} value={item.source} onChange={(event) => setRequirement(index, { source: event.target.value })} placeholder="Source (e.g. PRD 2.1)" />
              <select aria-label="Status" className={selectClass} value={item.status} onChange={(event) => setRequirement(index, { status: event.target.value as KnowledgeRequirement["status"] })}><option value="draft">Draft</option><option value="approved">Approved</option></select>
              <select aria-label="Priority" className={selectClass} value={item.priority} onChange={(event) => setRequirement(index, { priority: event.target.value as KnowledgeRequirement["priority"] })}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>
              <Button variant="ghost" size="icon" onClick={() => removeRequirement(index)} aria-label={`Remove ${item.id}`} className="hover:text-destructive"><X /></Button>
            </div>)}
            <Button variant="outline" size="sm" onClick={addRequirement} disabled={draft.requirements.length >= KNOWLEDGE_LIMITS.requirements}><Plus />Add requirement</Button>
          </CardContent>
        </Card>
      </TabsContent>

      {KNOWLEDGE_SECTIONS.map((section) => <TabsContent key={section.key} value={section.key}>
        <Card>
          <CardHeader><CardTitle>{section.title}</CardTitle><CardDescription>{section.hint}</CardDescription></CardHeader>
          <CardContent className="space-y-1.5">
            <Textarea aria-label={section.title} rows={16} className="font-mono text-xs leading-relaxed" maxLength={KNOWLEDGE_LIMITS.section} value={draft.sections[section.key]} onChange={(event) => setSection(section.key, event.target.value)} placeholder={section.placeholder} />
            <p className="text-right text-xs text-muted-foreground tabular-nums">{count(draft.sections[section.key].length)} / {count(KNOWLEDGE_LIMITS.section)}</p>
          </CardContent>
        </Card>
      </TabsContent>)}
    </Tabs>

    <AlertDialog open={deleting} onOpenChange={(open) => { if (!busy) setDeleting(open); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Delete {knowledge.name}?</AlertDialogTitle><AlertDialogDescription>New runs can no longer use it. Runs that already used it keep their own copy.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={(event) => { event.preventDefault(); void remove(); }} className="bg-destructive text-white hover:bg-destructive/90">Delete</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
