"use client";

import { useState, type FormEvent } from "react";
import { Clock, Copy, KeyRound } from "lucide-react";
import { toast } from "sonner";
import type { SuiteDetail } from "@/lib/suite-types";
import { requestJson } from "./data";
import { formatDate } from "./format";
import { ErrorState } from "./components/ui/Feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export default function SuiteAutomation({ detail, refresh }: { detail: SuiteDetail; refresh: () => Promise<void> }) {
  const { suite, schedule } = detail;
  const [hours, setHours] = useState(schedule ? schedule.intervalMinutes / 60 : 24);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const eligible = !suite.archived && !!suite.targetUrl && suite.cases.some((test) => test.enabled);
  const base = `/api/regression-suites/${encodeURIComponent(suite.id)}`;
  async function mutate(path: string, method: string, body?: unknown) {
    setBusy(true); setError(null);
    try {
      const result = await requestJson<{ token?: string }>(`${base}/${path}`, { method, ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
      if (path === "ci-token") setToken(result.token ?? null);
      await refresh(); toast.success(path === "schedule" ? "Schedule updated." : "CI authorization updated.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update suite automation."); }
    finally { setBusy(false); }
  }
  function scheduleRun(event: FormEvent) {
    event.preventDefault();
    void mutate("schedule", "PUT", { intervalMinutes: hours * 60 });
  }
  async function copyToken() {
    if (!token) return;
    try { await navigator.clipboard.writeText(token); toast.success("Token copied. Store it as a CI secret."); }
    catch { toast.error("Clipboard is unavailable. Copy the displayed token manually."); }
  }
  return <div className="grid gap-4 lg:grid-cols-2">
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Clock className="size-5" />Recurring regression</CardTitle><CardDescription>Runs the latest saved revision and all enabled assertions against the default deployment. No browser tab needs to stay open.</CardDescription></CardHeader><CardContent className="space-y-4">
      <p className="text-xs text-muted-foreground">Requires queue mode and a running worker (`npm run worker`). Intervals are 1–168 hours. Missed intervals are not replayed in a burst; suite overlap and normal user quotas can prevent a launch and are reported.</p>
      {schedule ? <div className="space-y-1 text-sm"><p>Every {schedule.intervalMinutes / 60} hours · next due {formatDate(schedule.nextRunAt)} (your local time)</p>{schedule.lastAttemptAt && <p className="text-xs text-muted-foreground">Last attempted {formatDate(schedule.lastAttemptAt)}</p>}{schedule.lastError && <Alert variant="destructive"><AlertTitle>Last scheduled attempt did not launch cleanly</AlertTitle><AlertDescription>{schedule.lastError}</AlertDescription></Alert>}</div> : <p className="text-sm text-muted-foreground">Not scheduled.</p>}
      {!eligible && <p className="text-xs text-muted-foreground">Save a default deployment and at least one reviewed, enabled assertion before enabling automation.</p>}
      <form onSubmit={scheduleRun} className="space-y-3"><div className="grid gap-2"><Label htmlFor="suite-schedule-hours">Interval in hours</Label><Input id="suite-schedule-hours" type="number" min={1} max={168} step={1} required value={hours} onChange={(event) => setHours(Number(event.target.value))} /></div><div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy || !eligible}>{schedule ? "Update schedule" : "Enable schedule"}</Button>{schedule && <Button type="button" variant="outline" disabled={busy} onClick={() => void mutate("schedule", "DELETE")}>Disable schedule</Button>}</div></form>
    </CardContent></Card>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="size-5" />CI / deployment trigger</CardTitle><CardDescription>A revocable token may launch and read executions of this suite only. Its hash—not the token—is stored on the server.</CardDescription></CardHeader><CardContent className="space-y-4">
      <p className="text-sm">{detail.ciEnabled ? "A CI token is active." : "No CI token is active."} Rotating invalidates the previous token immediately.</p>
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy || !eligible} onClick={() => void mutate("ci-token", "POST")}>{detail.ciEnabled ? "Rotate CI token" : "Create CI token"}</Button>{detail.ciEnabled && <Button variant="outline" disabled={busy} onClick={() => void mutate("ci-token", "DELETE")}>Revoke token</Button>}</div>
      {token && <div className="space-y-2"><Label htmlFor="suite-ci-token">Copy now—shown only in this view</Label><Textarea id="suite-ci-token" readOnly value={token} rows={2} className="font-mono text-xs" /><Button variant="outline" size="sm" onClick={copyToken}><Copy />Copy token</Button><p className="text-xs text-muted-foreground">Save as QASCADE_SUITE_TOKEN in your CI secret store. Never put it in source code or logs.</p></div>}
      <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm">Launch and poll from CI</summary><div className="mt-3 space-y-3 text-xs text-muted-foreground"><p>Set QASCADE_URL to this app's origin. Use a unique, stable request key per CI attempt; retrying that key returns the same execution rather than launching another.</p><pre className="overflow-x-auto whitespace-pre rounded-md bg-muted p-3">{`curl --fail-with-body -X POST "$QASCADE_URL${base}/trigger" \\\n  -H "Authorization: Bearer $QASCADE_SUITE_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d '{"requestKey":"pipeline-commit-attempt"}'`}</pre><p>The response contains execution.id. Poll until terminal status; treat only execution.result.status = passed as a successful gate. Failed, blocked, incomplete, error and stopped are non-passes. A selected subset is not a full-suite result.</p><pre className="overflow-x-auto whitespace-pre rounded-md bg-muted p-3">{`curl --fail-with-body "$QASCADE_URL${base}/trigger?executionId=$EXECUTION_ID" \\\n  -H "Authorization: Bearer $QASCADE_SUITE_TOKEN"`}</pre><p>CI may override targetUrl and select caseIds, subject to safety and suite ownership checks. It cannot read saved passwords or replace credentials. Scheduled and CI runs use the saved account and fixtures.</p></div></details>
    </CardContent></Card>
    {error && <div className="lg:col-span-2"><ErrorState message={error} /></div>}
  </div>;
}
