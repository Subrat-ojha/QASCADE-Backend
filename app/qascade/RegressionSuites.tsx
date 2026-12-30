"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, Download, Edit, Loader2, Play, Plus, Search, Workflow } from "lucide-react";
import { toast } from "sonner";
import type { RegressionSuite, SuiteDetail, SuiteExecution } from "@/lib/suite-types";
import { targetUrls } from "@/lib/targets";
import { requestJson, useRegressionSuite, useRegressionSuites, useWorkspace } from "./data";
import { formatDate } from "./format";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import SuiteEditor from "./SuiteEditor";
import SuiteImport from "./SuiteImport";
import SuiteAutomation from "./SuiteAutomation";
import SuiteExecutionView from "./SuiteExecution";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function RegressionSuites() {
  const router = useRouter();
  const params = useSearchParams();
  const workspace = useWorkspace();
  const suites = useRegressionSuites();
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(params.has("app"));
  const selectedId = params.get("suite") ?? suites.data?.suites.find((suite) => !suite.archived)?.id ?? null;
  const detail = useRegressionSuite(selectedId);
  const visible = useMemo(() => (suites.data?.suites ?? []).filter((suite) => (showArchived || !suite.archived) && `${suite.name} ${suite.description} ${suite.tags.join(" ")}`.toLowerCase().includes(search.toLowerCase())), [suites.data, search, showArchived]);
  const source = workspace.sessions.find((run) => run.id === params.get("from"));
  function suiteHref(id: string) {
    const query = new URLSearchParams({ suite: id });
    for (const key of ["from", "worker", "case"]) { const value = params.get(key); if (value) query.set(key, value); }
    return `/regression-suites?${query}`;
  }
  async function refresh() { await Promise.all([suites.refresh(), detail.refresh()]); }
  return <div className="mx-auto w-full max-w-7xl space-y-6 p-4 md:p-8">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><Workflow className="size-6" />Regression Suite</h1><p className="mt-2 max-w-3xl text-sm text-muted-foreground">Save repeatable assertions, promote recorded cases for review, and rerun the same contract manually, on a schedule or from CI.</p></div><Button onClick={() => setCreating(true)}><Plus />New suite</Button></header>
    {suites.error ? <ErrorState message={suites.error} onRetry={suites.refresh} /> : suites.loading ? <LoadingState label="Loading saved suites…" /> : <div className="grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <Card className="min-w-0"><CardContent className="space-y-4 pt-5"><div className="relative"><Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" /><Input aria-label="Search suites and tags" className="pl-8" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search suites / tags" /></div><div className="flex items-center gap-2"><Checkbox id="suite-show-archived" checked={showArchived} onCheckedChange={(checked) => setShowArchived(checked === true)} /><Label htmlFor="suite-show-archived" className="text-xs">Show archived</Label></div><nav aria-label="Regression suites" className="space-y-2">{visible.map((suite) => <Link key={suite.id} href={suiteHref(suite.id)} className={`block rounded-md border p-3 text-sm transition-colors ${suite.id === selectedId ? "border-primary bg-primary/5" : "hover:bg-muted"}`}><span className="block font-medium break-words">{suite.name}</span><span className="mt-1 block text-xs text-muted-foreground">{suite.enabledCount} enabled / {suite.caseCount} saved · r{suite.revision}{suite.archived ? " · archived" : ""}</span><span className="mt-1 block truncate text-xs text-muted-foreground">{suite.tags.join(" · ")}</span></Link>)}</nav>{!visible.length && <p className="text-sm text-muted-foreground">{suites.data?.suites.length ? "No suites match." : "No saved suites yet."}</p>}</CardContent></Card>
      <div className="min-w-0 space-y-5">{detail.error ? <ErrorState message={detail.error} onRetry={detail.refresh} /> : selectedId && !detail.data ? <LoadingState label="Loading suite definition…" /> : detail.data ? <SuiteWorkspace key={detail.data.suite.id} detail={detail.data} refresh={refresh} /> : <Card><CardContent className="space-y-3 py-10"><Workflow className="size-7 text-muted-foreground" /><h2 className="text-lg font-semibold">Build a repeatable regression contract</h2><p className="max-w-xl text-sm text-muted-foreground">Create a suite, write explicit expected outcomes or import your own recorded cases, review the actions, then enable the checks. Empty history never counts as a passing suite.</p><Button onClick={() => setCreating(true)}><Plus />Create your first suite</Button></CardContent></Card>}</div>
    </div>}
    {creating && <CreateSuite defaultTarget={source ? targetUrls(source.prompt)[0] ?? "" : params.get("app") ?? ""} onClose={() => setCreating(false)} onCreated={async (suite) => { await suites.refresh(); setCreating(false); router.push(suiteHref(suite.id)); }} />}
  </div>;
}

function CreateSuite({ defaultTarget, onClose, onCreated }: { defaultTarget: string; onClose: () => void; onCreated: (suite: RegressionSuite) => Promise<void> }) {
  const [name, setName] = useState("");
  const [targetUrl, setTargetUrl] = useState(defaultTarget);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const value = await requestJson<{ suite: RegressionSuite }>("/api/regression-suites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, targetUrl, description: "", tags: [], options: {}, cases: [] }) });
      await onCreated(value.suite); toast.success("Suite created. Add assertions or import recorded cases.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not create the suite."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent><DialogHeader><DialogTitle>New regression suite</DialogTitle><DialogDescription>Suite definitions are separate from execution reports. Start empty, then add reviewed assertions or import recorded candidates.</DialogDescription></DialogHeader><form onSubmit={create} className="space-y-4"><div className="grid gap-2"><Label htmlFor="suite-create-name">Suite name</Label><Input id="suite-create-name" required autoFocus maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="Checkout regression" /></div><div className="grid gap-2"><Label htmlFor="suite-create-url">Default deployment URL (optional until execution)</Label><Input id="suite-create-url" type="url" value={targetUrl} onChange={(event) => setTargetUrl(event.target.value)} placeholder="https://staging.example.com" /></div>{error && <ErrorState message={error} />}<DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create suite"}</Button></DialogFooter></form></DialogContent></Dialog>;
}

function SuiteWorkspace({ detail, refresh }: { detail: SuiteDetail; refresh: () => Promise<void> }) {
  const { suite } = detail;
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get("run") ? "runs" : "cases");
  const [editing, setEditing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [running, setRunning] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enabled = suite.cases.filter((test) => test.enabled);
  const hasActiveRun = detail.executions.some((execution) => execution.status === "starting" || execution.status === "running");
  const executionId = params.get("run") ?? detail.executions[0]?.id ?? null;
  function openExecution(id: string) {
    setTab("runs"); router.push(`/regression-suites?${new URLSearchParams({ suite: suite.id, run: id })}`);
  }
  async function archive() {
    setBusy(true); setError(null);
    try { await requestJson(`/api/regression-suites/${encodeURIComponent(suite.id)}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: suite.revision }) }); await refresh(); setArchiving(false); toast.success("Suite archived; schedule and CI token disabled. History retained."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not archive the suite."); }
    finally { setBusy(false); }
  }
  return <>
    <Card><CardHeader><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><CardTitle className="break-words">{suite.name}</CardTitle><CardDescription className="mt-2">Revision {suite.revision} · updated {formatDate(suite.updatedAt)} · {enabled.length}/{suite.cases.length} enabled{suite.archived ? " · archived" : ""}</CardDescription></div>{!suite.archived && <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => setEditing(true)}><Edit />Edit suite</Button><Button variant="outline" size="sm" onClick={() => setImporting(true)}><Download />Import recorded cases</Button><Button size="sm" onClick={() => setRunning(true)} disabled={!enabled.length || hasActiveRun}><Play />Run suite</Button></div>}</div></CardHeader><CardContent className="space-y-3">{suite.description && <p className="text-sm whitespace-pre-wrap text-muted-foreground">{suite.description}</p>}<p className="break-all text-sm text-muted-foreground">Default target: {suite.targetUrl || "Not set"}</p><div className="flex flex-wrap gap-2">{suite.tags.map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}{detail.account && <Badge variant="outline">Saved test account: {detail.account.username}</Badge>}{suite.fixtures.length > 0 && <Badge variant="outline">{suite.fixtures.length} saved fixtures</Badge>}</div>{hasActiveRun && <p className="text-xs text-muted-foreground">An execution of this suite is active. Another launch waits for it to finish; this prevents overlapping use of saved accounts.</p>}{params.get("from") && !suite.archived && <Alert><AlertTitle>Recorded case ready for promotion</AlertTitle><AlertDescription><p>Import into this suite as a draft, then review actions and expected results before enabling.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => setImporting(true)}>Import selected recorded case</Button></AlertDescription></Alert>}</CardContent></Card>
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Suite sections">{[{ id: "cases", label: "Assertions" }, { id: "runs", label: "Executions" }, { id: "automation", label: "Schedule & CI" }].map((item) => <Button key={item.id} aria-pressed={tab === item.id} variant={tab === item.id ? "default" : "outline"} size="sm" onClick={() => setTab(item.id)}>{item.label}</Button>)}{!suite.archived && <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setArchiving(true)}><Archive />Archive</Button>}</div>
    {tab === "cases" && <Card><CardHeader><CardTitle>Versioned assertions</CardTitle><CardDescription>Reviewed definitions, not historical outcomes. No automatic assertion weakening; old revisions remain frozen in their executions. Cases are independent checks, not ordered cross-test dependencies.</CardDescription></CardHeader><CardContent className="space-y-3">{!suite.cases.length ? <p className="text-sm text-muted-foreground">No assertions yet. Edit this suite to add one, or import recorded cases as reviewable drafts.</p> : suite.cases.map((test) => <details key={test.id} className="rounded-md border p-4"><summary className="cursor-pointer text-sm font-medium"><span className="mr-2">{test.title}</span><Badge variant={test.enabled ? "secondary" : "outline"}>{test.enabled ? "enabled" : "draft / excluded"}</Badge></summary><div className="mt-3 space-y-3 text-sm"><p className="font-mono text-xs text-muted-foreground">{test.id}</p>{test.preconditions && <p className="whitespace-pre-wrap"><strong>Preconditions: </strong>{test.preconditions}</p>}<ol className="list-decimal space-y-1 pl-5">{test.steps.map((step, index) => <li key={index}>{step}</li>)}</ol><p className="whitespace-pre-wrap"><strong>Expected: </strong>{test.expectedResult || "Needs review"}</p><div className="flex flex-wrap gap-2">{test.tags.map((tag) => <Badge variant="outline" key={tag}>{tag}</Badge>)}</div>{test.source && <Link className="text-xs text-primary underline" href={`/scenarios?session=${encodeURIComponent(test.source.sessionId)}&worker=${encodeURIComponent(test.source.workerId)}&open=${encodeURIComponent(test.source.caseId)}`}>Original recorded observation</Link>}</div></details>)}</CardContent></Card>}
    {tab === "automation" && <SuiteAutomation key={suite.id} detail={detail} refresh={refresh} />}
    {tab === "runs" && <><Card><CardHeader><CardTitle>Execution history</CardTitle><CardDescription>Separate attempts retain their own revisions, targets and evidence. Starting/completed execution status alone is not a passing verdict.</CardDescription></CardHeader><CardContent>{!detail.executions.length ? <p className="text-sm text-muted-foreground">No executions yet.</p> : <div className="divide-y">{detail.executions.map((execution) => <button key={execution.id} type="button" onClick={() => openExecution(execution.id)} className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left text-sm hover:text-primary"><span>{formatDate(execution.createdAt)} · r{execution.suiteRevision} · {execution.trigger} · {execution.caseCount} checks · {execution.result ?? execution.status}</span><Badge variant={execution.result === "failed" || execution.status === "error" ? "destructive" : "outline"}>{execution.result ?? execution.status}</Badge></button>)}</div>}</CardContent></Card>{executionId && <SuiteExecutionView key={executionId} history={detail.executions} suiteId={suite.id} executionId={executionId} onExecution={openExecution} refreshSuite={refresh} />}</>}
    {editing && <SuiteEditor detail={detail} onClose={() => setEditing(false)} onSaved={refresh} />}
    {importing && <SuiteImport suite={suite} sourceId={params.get("from")} sourceWorker={params.get("worker")} sourceCase={params.get("case")} onClose={() => setImporting(false)} onImported={async () => { await refresh(); setTab("cases"); router.replace(`/regression-suites?suite=${encodeURIComponent(suite.id)}`); }} />}
    {running && <RunSuite detail={detail} onClose={() => setRunning(false)} onStarted={async (execution) => { setRunning(false); await refresh(); openExecution(execution.id); }} />}
    {archiving && <Dialog open onOpenChange={(open) => { if (!open && !busy) setArchiving(false); }}><DialogContent><DialogHeader><DialogTitle>Archive {suite.name}?</DialogTitle><DialogDescription>This stops future scheduled/CI launches and removes the CI token. Existing history is retained; an already running browser execution is not stopped.</DialogDescription></DialogHeader>{error && <ErrorState message={error} />}<DialogFooter><Button variant="outline" disabled={busy} onClick={() => setArchiving(false)}>Cancel</Button><Button disabled={busy} onClick={archive}>Archive suite</Button></DialogFooter></DialogContent></Dialog>}
  </>;
}

function RunSuite({ detail, onClose, onStarted }: { detail: SuiteDetail; onClose: () => void; onStarted: (execution: SuiteExecution) => Promise<void> }) {
  const [suite] = useState(() => detail.suite);
  const workspace = useWorkspace();
  const enabled = suite.cases.filter((test) => test.enabled);
  const [selected, setSelected] = useState(() => new Set(enabled.map((test) => test.id)));
  const [targetUrl, setTargetUrl] = useState(suite.targetUrl);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginUrl, setLoginUrl] = useState("");
  const [requestKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const value = await requestJson<{ execution: SuiteExecution }>(`/api/regression-suites/${encodeURIComponent(suite.id)}/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestKey, revision: suite.revision, targetUrl, caseIds: [...selected], ...((username || password || loginUrl) && { credentials: { username, password, ...(loginUrl && { loginUrl }) } }) }) });
      setPassword(""); void workspace.refresh(); await onStarted(value.execution);
      if (value.execution.status === "error") toast.error(value.execution.error ?? "Suite launch failed; see the recorded execution."); else toast.success("Suite execution created from the selected revision.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not start the suite."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Run {suite.name} · revision {suite.revision}</DialogTitle><DialogDescription>The selected assertions and saved fixture versions are frozen for this run. Drafts are excluded. Normal browser safety and user limits apply.</DialogDescription></DialogHeader><form onSubmit={run} className="space-y-4"><div className="grid gap-2"><Label htmlFor="suite-run-url">Deployment URL</Label><Input id="suite-run-url" type="url" required value={targetUrl} onChange={(event) => setTargetUrl(event.target.value)} /></div><div className="space-y-2"><p className="text-sm font-medium">{selected.size} of {enabled.length} enabled assertions selected</p>{enabled.map((test) => <label key={test.id} className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm"><Checkbox checked={selected.has(test.id)} onCheckedChange={(checked) => setSelected((current) => { const next = new Set(current); if (checked === true) next.add(test.id); else next.delete(test.id); return next; })} /><span className="break-words">{test.title}</span></label>)}</div>{selected.size < enabled.length && <p className="text-xs text-muted-foreground">This will be a partial suite execution. A subset pass does not establish full-suite coverage.</p>}<details className="rounded-md border p-3"><summary className="cursor-pointer text-sm">One-run test account override</summary><div className="mt-3 grid gap-3"><p className="text-xs text-muted-foreground">{detail.account ? `Default: ${detail.account.username}.` : "No saved account."} Leave blank to use the suite's saved account (if present). Overrides are encrypted for this run, not saved back to the suite.</p><Label htmlFor="suite-run-user">Username / email</Label><Input id="suite-run-user" autoComplete="off" value={username} onChange={(event) => setUsername(event.target.value)} /><Label htmlFor="suite-run-password">Password</Label><Input id="suite-run-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /><Label htmlFor="suite-run-login">Login URL (optional)</Label><Input id="suite-run-login" type="url" value={loginUrl} onChange={(event) => setLoginUrl(event.target.value)} /></div></details>{error && <ErrorState message={error} />}<DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !selected.size || !targetUrl.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Play />}{busy ? "Creating execution…" : "Run selected assertions"}</Button></DialogFooter></form></DialogContent></Dialog>;
}
