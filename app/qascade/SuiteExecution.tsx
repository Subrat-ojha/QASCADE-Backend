"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, RotateCcw, Square } from "lucide-react";
import { toast } from "sonner";
import type { SuiteExecution, SuiteExecutionSummary } from "@/lib/suite-types";
import VisualRegression from "./VisualRegression";
import { requestJson, stopRun, useRegressionExecution, useWorkspace } from "./data";
import { findingHref, formatDate, runHref } from "./format";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function SuiteExecutionView({ suiteId, executionId, history, onExecution, refreshSuite }: { suiteId: string; executionId: string; history: SuiteExecutionSummary[]; onExecution: (id: string) => void; refreshSuite: () => Promise<void> }) {
  const resource = useRegressionExecution(suiteId, executionId);
  const workspace = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey] = useState(() => crypto.randomUUID());
  const execution = resource.data?.execution;
  async function retry() {
    if (!execution) return;
    setBusy(true); setError(null);
    try {
      const value = await requestJson<{ execution: SuiteExecution }>(`/api/regression-suites/${encodeURIComponent(suiteId)}/runs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestKey: retryKey, retryOf: execution.id }) });
      await refreshSuite(); onExecution(value.execution.id); void workspace.refresh();
      toast.success("Retry recorded as a separate execution.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not retry failed checks."); }
    finally { setBusy(false); }
  }
  async function stop() {
    if (!execution?.sessionId) return;
    setBusy(true); setError(null);
    try { await stopRun(execution.sessionId); await resource.refresh(); await refreshSuite(); void workspace.refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not stop this execution."); }
    finally { setBusy(false); }
  }
  if (resource.error) return <ErrorState message={resource.error} onRetry={resource.refresh} />;
  if (!execution) return <LoadingState label="Loading suite execution…" />;
  const running = execution.status === "starting" || execution.status === "running";
  const result = execution.result;
  const retryable = !running && result?.cases.some((test) => test.status === "failed" || test.status === "blocked");
  return <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-3"><CardTitle>Execution · {execution.snapshot.name}</CardTitle><Badge variant={result?.status === "failed" || execution.status === "error" ? "destructive" : "outline"}>{result?.status ?? execution.status}</Badge></div><CardDescription>Snapshot revision {execution.suiteRevision} · {execution.trigger} · {formatDate(execution.createdAt)} · {execution.snapshot.cases.length} of {execution.snapshot.totalEnabled} enabled assertions selected</CardDescription></CardHeader><CardContent className="space-y-4">
    <p className="break-all text-sm text-muted-foreground">Target: {execution.targetUrl}</p>
    {execution.retryOf && <p className="text-xs text-muted-foreground">Separate retry of <button className="text-primary underline" onClick={() => onExecution(execution.retryOf!)}>{execution.retryOf.slice(0, 12)}</button>. The original failure remains in history; a retry pass is not a clean first-attempt pass.</p>}
    {execution.snapshot.cases.length < execution.snapshot.totalEnabled && <Alert><AlertTitle>Partial suite selection</AlertTitle><AlertDescription>Only {execution.snapshot.cases.length} assertions were requested. A pass here does not establish that the entire suite passed.</AlertDescription></Alert>}
    {execution.error && <ErrorState message={execution.error} />}
    <div className="flex flex-wrap gap-2">{result && <><Badge variant="outline">{result.passed} passed</Badge><Badge variant={result.failed ? "destructive" : "outline"}>{result.failed} failed</Badge><Badge variant="outline">{result.blocked} blocked</Badge><Badge variant="outline">{result.unverified} unverified</Badge></>}{execution.sessionId && <Button asChild variant="outline" size="sm"><Link href={runHref(execution.sessionId)}><ExternalLink />Browser, activity and artifacts</Link></Button>}{running && execution.sessionId && <Button variant="outline" size="sm" disabled={busy} onClick={stop}><Square />Stop</Button>}{retryable && <Button variant="outline" size="sm" disabled={busy} onClick={retry}><RotateCcw />Retry failed / blocked assertions</Button>}</div>
    {error && <ErrorState message={error} />}
    <p className="text-xs text-muted-foreground">Results match stable case IDs, not an agent's summary. Missing, skipped, blocked and stopped checks are never inferred as passed. Tests in a worker share its browser; this is not deterministic recording replay.</p>
    {!running && result && <VisualRegression execution={execution} history={history} />}
    <div className="space-y-3">{execution.snapshot.cases.map((definition) => {
      const observed = result?.cases.find((test) => test.id === definition.id);
      return <details key={definition.id} className="rounded-md border p-4"><summary className="cursor-pointer text-sm font-medium"><span className="mr-2">{definition.title}</span><Badge variant={observed?.status === "failed" ? "destructive" : "outline"}>{observed?.status ?? (running ? "pending" : "not recorded")}</Badge></summary><div className="mt-3 space-y-3 text-sm"><p className="font-mono text-xs text-muted-foreground">{definition.id}</p>{definition.preconditions && <p className="whitespace-pre-wrap"><strong>Preconditions: </strong>{definition.preconditions}</p>}<ol className="list-decimal space-y-1 pl-5">{definition.steps.map((step, index) => <li key={index}>{step}</li>)}</ol><p className="whitespace-pre-wrap"><strong>Expected: </strong>{definition.expectedResult}</p><div className="space-y-2">{observed?.notes.map((note, index) => <p key={index} className="rounded-md bg-muted p-3 whitespace-pre-wrap text-muted-foreground">{note}</p>)}</div><div className="flex flex-wrap gap-3">{observed?.evidence.map((evidence, index) => <div key={index} className="flex flex-wrap gap-3"><Link className="text-xs text-primary underline" href={`/scenarios?session=${encodeURIComponent(evidence.sessionId)}&worker=${encodeURIComponent(evidence.workerId)}&open=${encodeURIComponent(evidence.caseId)}`}>Case evidence {index + 1}</Link>{evidence.bugIds.map((id) => <Link key={id} className="text-xs text-primary underline" href={findingHref(evidence.sessionId, id)}>Finding #{id}</Link>)}</div>)}</div></div></details>;
    })}</div>
  </CardContent></Card>;
}
