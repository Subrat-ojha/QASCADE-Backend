"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import type { RegressionSuite } from "@/lib/suite-types";
import { requestJson, useSession, useWorkspace } from "./data";
import { caseRows, formatDate, runTitle } from "./format";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

export default function SuiteImport({ suite, sourceId, sourceWorker, sourceCase, onClose, onImported }: { suite: RegressionSuite; sourceId?: string | null; sourceWorker?: string | null; sourceCase?: string | null; onClose: () => void; onImported: () => Promise<void> }) {
  const workspace = useWorkspace();
  const [chosenRun, setChosenRun] = useState<string | null>(sourceId ?? null);
  const runId = chosenRun ?? workspace.sessions[0]?.id ?? null;
  const source = useSession(runId);
  const tests = useMemo(() => source.session ? caseRows(source.session) : [], [source.session]);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const key = (workerId: string, id: string) => JSON.stringify([workerId, id]);
  const selected = selection ?? new Set(tests.filter((test) => !sourceCase || runId !== sourceId || test.id === sourceCase && (!sourceWorker || test.workerId === sourceWorker)).map((test) => key(test.workerId, test.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function importCases(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const result = await requestJson<{ imported: number; skipped: number }>(`/api/regression-suites/${encodeURIComponent(suite.id)}/import`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: suite.revision, sessionId: runId, caseIds: tests.filter((test) => selected.has(key(test.workerId, test.id))).map((test) => ({ workerId: test.workerId, caseId: test.id })) }) });
      await onImported(); toast.success(`${result.imported} draft candidates imported; ${result.skipped} duplicates skipped. Review and enable them before running.`); onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not import recorded cases."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Import recorded cases into {suite.name}</DialogTitle><DialogDescription>Titles become editable candidates; observations remain historical evidence. Imported checks are drafts until you add repeatable actions, review the expected outcome and enable them. No old pass/fail status becomes a new result.</DialogDescription></DialogHeader><form onSubmit={importCases} className="space-y-4">
    <div className="grid gap-2"><Label htmlFor="suite-import-run">Source run</Label><select id="suite-import-run" className="h-10 w-full min-w-0 rounded-md border bg-background px-3 text-sm" value={runId ?? ""} disabled={busy} onChange={(event) => { setChosenRun(event.target.value); setSelection(null); }}>
      {!workspace.sessions.length && !sourceId && <option value="">No recorded runs</option>}{sourceId && !workspace.sessions.some((run) => run.id === sourceId) && <option value={sourceId}>Selected source run</option>}{workspace.sessions.map((run) => <option key={run.id} value={run.id}>{runTitle(run.prompt)} · {formatDate(run.createdAt)} · {run.caseCounts?.total ?? "Untracked"} cases</option>)}
    </select></div>
    {workspace.error && <ErrorState message={workspace.error} onRetry={workspace.refresh} />}{source.error && <ErrorState message={source.error} onRetry={source.refresh} />}
    {source.loading ? <LoadingState label="Loading source observations…" /> : !tests.length ? <p className="text-sm text-muted-foreground">No tracked cases in this run. Legacy or empty records cannot establish reusable coverage.</p> : <><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" onClick={() => setSelection(new Set(tests.map((test) => key(test.workerId, test.id))))}>Select all</Button><Button type="button" variant="ghost" size="sm" onClick={() => setSelection(new Set())}>Clear selection</Button><span className="self-center text-xs text-muted-foreground">{selected.size} selected · suite limit 40</span></div><div className="divide-y rounded-md border">{tests.map((test) => <label key={key(test.workerId, test.id)} className="flex cursor-pointer items-start gap-3 p-3"><Checkbox checked={selected.has(key(test.workerId, test.id))} aria-label={`Import ${test.title} (${test.workerName})`} onCheckedChange={(checked) => setSelection((current) => { const next = new Set(current ?? selected); if (checked === true) next.add(key(test.workerId, test.id)); else next.delete(key(test.workerId, test.id)); return next; })} /><span className="min-w-0"><span className="block text-sm font-medium break-words">{test.title}</span><span className="block text-xs text-muted-foreground">{test.workerName} · previously {test.status.replaceAll("_", " ")}</span></span></label>)}</div></>}
    {error && <ErrorState message={error} />}<div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !selected.size || !runId || source.loading}><Download />{busy ? "Importing…" : "Import as draft candidates"}</Button></div>
  </form></DialogContent></Dialog>;
}
