"use client";

import { useState, type FormEvent } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { RegressionCase, RegressionSuite, SuiteDetail } from "@/lib/suite-types";
import { MAX_SUITE_CASES } from "@/lib/suite-types";
import { requestJson } from "./data";
import { ErrorState } from "./components/ui/Feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export default function SuiteEditor({ detail, onClose, onSaved }: { detail: SuiteDetail; onClose: () => void; onSaved: () => Promise<void> }) {
  const [draft, setDraft] = useState(() => structuredClone(detail.suite));
  const [suiteTags, setSuiteTags] = useState(detail.suite.tags.join(", "));
  const [caseTags, setCaseTags] = useState<Record<string, string>>(() => Object.fromEntries(detail.suite.cases.map((test) => [test.id, test.tags.join(", ")])));
  const [files, setFiles] = useState<File[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginUrl, setLoginUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [clearAccount, setClearAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stale = detail.suite.revision > draft.revision;
  function updateCase(id: string, patch: Partial<RegressionCase>) {
    setDraft((current) => ({ ...current, cases: current.cases.map((test) => test.id === id ? { ...test, ...patch } : test) }));
  }
  function addCase() {
    const id = `RS-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
    setDraft((current) => ({ ...current, cases: [...current.cases, { id, title: "", preconditions: "", steps: [], expectedResult: "", tags: [], enabled: false }] }));
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      if (files.some((file) => file.size > 10 * 1024 * 1024)) throw new Error("Each fixture must be 10 MiB or smaller.");
      const credentials = clearAccount ? null : username || password || loginUrl || notes ? { username, password, ...(loginUrl && { loginUrl }), ...(notes && { notes }) } : undefined;
      const form = new FormData();
      form.set("payload", JSON.stringify({ revision: draft.revision, name: draft.name, description: draft.description, tags: suiteTags.split(",").map((tag) => tag.trim()).filter(Boolean), targetUrl: draft.targetUrl, options: draft.options, cases: draft.cases.map(({ source: _source, ...test }) => ({ ...test, steps: test.steps.map((step) => step.trim()).filter(Boolean), tags: (caseTags[test.id] ?? "").split(",").map((tag) => tag.trim()).filter(Boolean) })), removeFixtures: [...removed], ...(credentials !== undefined && { credentials }) }));
      for (const file of files) form.append("fixtures", file);
      const result = await requestJson<{ suite: RegressionSuite }>(`/api/regression-suites/${encodeURIComponent(draft.id)}`, { method: "PUT", body: form });
      setDraft(result.suite); setPassword("");
      await onSaved(); toast.success("Suite revision saved."); onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the suite."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-4xl"><DialogHeader><DialogTitle>Edit regression suite · revision {draft.revision}</DialogTitle><DialogDescription>Changes create a new revision. Queued and historical runs keep their original assertions and fixture snapshots. No automatic assertion healing.</DialogDescription></DialogHeader>
    <form onSubmit={save} className="space-y-5">
      {stale && <Alert variant="destructive"><AlertTitle>A newer suite revision exists</AlertTitle><AlertDescription>Close and reopen this editor to load it. Your current draft will not overwrite a newer revision.</AlertDescription></Alert>}
      <fieldset disabled={busy} className="space-y-4">
        <div className="grid gap-2"><Label htmlFor="suite-edit-name">Suite name</Label><Input id="suite-edit-name" required maxLength={120} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></div>
        <div className="grid gap-2"><Label htmlFor="suite-edit-description">Description / scope</Label><Textarea id="suite-edit-description" rows={2} maxLength={2000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></div>
        <div className="grid gap-4 sm:grid-cols-2"><div className="grid gap-2"><Label htmlFor="suite-edit-url">Default deployment URL</Label><Input id="suite-edit-url" type="url" value={draft.targetUrl} placeholder="https://staging.example.com" onChange={(event) => setDraft({ ...draft, targetUrl: event.target.value })} /></div><div className="grid gap-2"><Label htmlFor="suite-edit-tags">Suite tags (comma separated)</Label><Input id="suite-edit-tags" value={suiteTags} onChange={(event) => setSuiteTags(event.target.value)} /></div></div>
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Reusable assertions · {draft.cases.length}/{MAX_SUITE_CASES}</h3><Button type="button" variant="outline" size="sm" onClick={addCase} disabled={draft.cases.length >= MAX_SUITE_CASES}><Plus />Add assertion</Button></div>
        {!draft.cases.length && <p className="text-sm text-muted-foreground">Add an assertion or import recorded cases after saving. A saved observation is only a candidate until reviewed.</p>}
        {draft.cases.map((test, index) => <details key={test.id} open className="rounded-lg border p-4"><summary className="cursor-pointer text-sm font-medium">{index + 1}. {test.title || "New assertion"} <Badge variant="outline">{test.enabled ? "enabled" : "draft"}</Badge></summary><div className="mt-4 space-y-3">
          <div className="flex items-center justify-between gap-2"><code className="text-xs text-muted-foreground">{test.id}</code><Button type="button" variant="ghost" size="sm" onClick={() => setDraft({ ...draft, cases: draft.cases.filter((item) => item.id !== test.id) })}><Trash2 />Remove from next revision</Button></div>
          <div className="grid gap-2"><Label htmlFor={`title-${test.id}`}>Assertion title</Label><Input id={`title-${test.id}`} required maxLength={500} value={test.title} onChange={(event) => updateCase(test.id, { title: event.target.value })} placeholder="An expired coupon is rejected without changing the total" /></div>
          <div className="grid gap-2"><Label htmlFor={`setup-${test.id}`}>Preconditions / setup</Label><Textarea id={`setup-${test.id}`} rows={2} value={test.preconditions} onChange={(event) => updateCase(test.id, { preconditions: event.target.value })} placeholder="A test customer with one item in their cart; no real purchase" /></div>
          <div className="grid gap-2"><Label htmlFor={`steps-${test.id}`}>Actions (one per line, in order)</Label><Textarea id={`steps-${test.id}`} rows={3} required={test.enabled} value={test.steps.join("\n")} onChange={(event) => updateCase(test.id, { steps: event.target.value.split("\n") })} placeholder="Open checkout\nEnter an expired coupon\nApply the coupon" /></div>
          <div className="grid gap-2"><Label htmlFor={`expected-${test.id}`}>Expected outcome</Label><Textarea id={`expected-${test.id}`} rows={2} required={test.enabled} value={test.expectedResult} onChange={(event) => updateCase(test.id, { expectedResult: event.target.value })} placeholder="An expired-coupon error is visible and the total is unchanged" /></div>
          <div className="grid gap-2"><Label htmlFor={`tags-${test.id}`}>Case tags (comma separated)</Label><Input id={`tags-${test.id}`} value={caseTags[test.id] ?? ""} onChange={(event) => setCaseTags((current) => ({ ...current, [test.id]: event.target.value }))} /></div>
          <div className="flex items-center gap-2"><Checkbox id={`enabled-${test.id}`} checked={test.enabled} onCheckedChange={(checked) => updateCase(test.id, { enabled: checked === true })} /><Label htmlFor={`enabled-${test.id}`}>Reviewed and enabled for future suite runs</Label></div>
          {test.source && <p className="rounded-md bg-muted p-3 text-xs whitespace-pre-wrap text-muted-foreground">Historical observation, not today's expected result: {test.source.notes || "No notes were recorded."}</p>}
          {test.discoverySource && <p className="text-xs text-muted-foreground">Promoted from <a className="text-primary underline" href={`/scenario-discovery?discovery=${encodeURIComponent(test.discoverySource.discoveryId)}`}>Scenario Discovery</a> · candidate {test.discoverySource.candidateId} revision {test.discoverySource.revision}. Discovery evidence is not itself a validation verdict.</p>}
        </div></details>)}
        <details className="rounded-lg border p-4"><summary className="cursor-pointer text-sm font-medium">Saved test account</summary><div className="mt-3 space-y-3"><p className="text-xs text-muted-foreground">{detail.account ? `Current account: ${detail.account.username}. Leave fields blank to keep it.` : "No account saved."} Passwords are encrypted and not sent to the model. Only one worker owns a supplied account. Use a dedicated test account; shared production accounts are unsafe.</p>
          {detail.account && <div className="flex items-center gap-2"><Checkbox id="suite-clear-account" checked={clearAccount} onCheckedChange={(checked) => setClearAccount(checked === true)} /><Label htmlFor="suite-clear-account">Remove saved account</Label></div>}
          <div className="grid gap-2"><Label htmlFor="suite-account-user">Replacement username / email</Label><Input id="suite-account-user" autoComplete="off" disabled={clearAccount} value={username} onChange={(event) => setUsername(event.target.value)} /></div><div className="grid gap-2"><Label htmlFor="suite-account-password">Replacement password</Label><Input id="suite-account-password" type="password" autoComplete="new-password" disabled={clearAccount} value={password} onChange={(event) => setPassword(event.target.value)} /></div><div className="grid gap-2"><Label htmlFor="suite-account-login">Login URL (optional)</Label><Input id="suite-account-login" type="url" disabled={clearAccount} value={loginUrl} onChange={(event) => setLoginUrl(event.target.value)} /></div><div className="grid gap-2"><Label htmlFor="suite-account-notes">Account instructions (no secrets)</Label><Textarea id="suite-account-notes" disabled={clearAccount} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} /></div>
        </div></details>
        <details className="rounded-lg border p-4"><summary className="cursor-pointer text-sm font-medium">Saved fixtures and execution limits</summary><div className="mt-3 space-y-3"><p className="text-xs text-muted-foreground">Up to 5 fixtures, each 10 MiB. New runs copy their snapshot's files; replacing a fixture does not rewrite old runs.</p>{draft.fixtures.map((fixture) => <label key={fixture.name} className="flex items-center gap-2 text-sm"><Checkbox checked={removed.has(fixture.name)} onCheckedChange={(checked) => setRemoved((current) => { const next = new Set(current); if (checked === true) next.add(fixture.name); else next.delete(fixture.name); return next; })} />Remove {fixture.name} ({Math.ceil(fixture.size / 1024)} KiB)</label>)}<Label htmlFor="suite-fixtures">Add / replace fixture files</Label><Input id="suite-fixtures" type="file" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
          <div className="grid gap-3 sm:grid-cols-3">{([{ key: "maxWorkers", label: "Worker ceiling", max: 8 }, { key: "concurrency", label: "Concurrent workers", max: 8 }, { key: "maxSteps", label: "Turns per worker", max: 500 }] as const).map(({ key, label, max }) => <div key={key} className="grid gap-2"><Label htmlFor={`suite-${key}`}>{label}</Label><Input id={`suite-${key}`} type="number" min={1} max={max} placeholder="Runtime default" value={draft.options[key] ?? ""} onChange={(event) => setDraft({ ...draft, options: { ...draft.options, [key]: event.target.value ? Number(event.target.value) : undefined } })} /></div>)}</div><p className="text-xs text-muted-foreground">User limits still apply. Cases within one worker share its browser; use explicit independent setup for each assertion. This is not staged dependency orchestration.</p>
        </div></details>
      </fieldset>
      {error && <ErrorState message={error} />}
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || stale}><Save />{busy ? "Saving…" : "Save new revision"}</Button></div>
    </form>
  </DialogContent></Dialog>;
}
