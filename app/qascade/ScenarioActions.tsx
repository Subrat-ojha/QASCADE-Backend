"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Play, Workflow } from "lucide-react";
import { toast } from "sonner";
import type { DiscoveryDetail, ScenarioDiscovery } from "@/lib/scenario-types";
import type { RunCredentials } from "@/lib/types";
import { requestJson, useRegressionSuite, useRegressionSuites } from "./data";
import ScenarioAccount from "./ScenarioAccount";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

export function ScenarioValidate({ discovery, candidateIds, onClose, onStarted }: { discovery: ScenarioDiscovery; candidateIds: string[]; onClose: () => void; onStarted: () => Promise<void> }) {
  const [revision] = useState(discovery.revision);
  const [credentials, setCredentials] = useState<RunCredentials>({ username: "", password: "" });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestKey] = useState(() => crypto.randomUUID());
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const account = credentials.username || credentials.password ? credentials : undefined;
      if (account && (!consent || !account.username || !account.password)) throw new Error("Authorize login and supply both username and password.");
      await requestJson<DiscoveryDetail>(`/api/scenario-discoveries/${encodeURIComponent(discovery.id)}/validate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision, candidateIds, ...(account && { credentials: account }), requestKey }) });
      setCredentials({ username: "", password: "" }); await onStarted(); toast.success("Validation queued with frozen candidate definitions.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not start validation."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>Validate {candidateIds.length} reviewed scenarios</DialogTitle><DialogDescription>Execute the selected revisions in a real browser. Expected outcomes are frozen; blocked prerequisites and missing evidence never become passes.</DialogDescription></DialogHeader><form onSubmit={submit} className="space-y-4"><fieldset disabled={busy} className="space-y-4"><p className="break-all text-sm">Target: {discovery.config.targetUrl}</p><ul className="list-disc space-y-1 pl-5 text-sm">{candidateIds.map((id) => { const candidate = discovery.candidates.find((item) => item.id === id); return <li key={id}>{candidate?.title ?? id} · revision {candidate?.revision}</li>; })}</ul><Alert><AlertTitle>Validation executes actions, not just discovery</AlertTitle><AlertDescription>Review every selected action and use an authorized test environment. No production purchases, messages, deletion or security changes. Discovery credentials have expired; resupply an account if the scenario requires one, or the prerequisite may be blocked.</AlertDescription></Alert>
    {discovery.config.allowLogin ? <div className="space-y-3"><div className="flex items-start gap-2"><Checkbox id="validation-login-consent" checked={consent} onCheckedChange={(checked) => { setConsent(checked === true); if (checked !== true) setCredentials({ username: "", password: "" }); }} /><Label htmlFor="validation-login-consent" className="leading-relaxed">I authorize login using this dedicated account for this validation.</Label></div>{consent && <ScenarioAccount prefix="scenario-validation" value={credentials} onChange={setCredentials} />}</div> : <p className="text-sm text-muted-foreground">Login was not authorized in this discovery. Rediscover with explicit login permission to explore authenticated scenarios.</p>}
    </fieldset>{error && <ErrorState message={error} />}<div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}><Play />{busy ? "Starting…" : "Start validation"}</Button></div></form></DialogContent></Dialog>;
}

export function ScenarioPromote({ discovery, candidateIds, onClose, onPromoted }: { discovery: ScenarioDiscovery; candidateIds: string[]; onClose: () => void; onPromoted: () => Promise<void> }) {
  const [revision] = useState(discovery.revision);
  const suites = useRegressionSuites();
  const [suiteId, setSuiteId] = useState("");
  const detail = useRegressionSuite(suiteId || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestKey] = useState(() => crypto.randomUUID());
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!detail.data) return;
    setBusy(true); setError(null);
    try {
      await requestJson<DiscoveryDetail & { suiteId: string }>(`/api/scenario-discoveries/${encodeURIComponent(discovery.id)}/promote`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision, candidateIds, suiteId, suiteRevision: detail.data.suite.revision, requestKey }) });
      await onPromoted(); toast.success("Reviewed definitions promoted as disabled regression drafts.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not promote scenarios."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="sm:max-w-xl"><DialogHeader><DialogTitle>Promote {candidateIds.length} reviewed scenarios</DialogTitle><DialogDescription>Copy definitions into an existing suite as disabled drafts, with discovery and validation provenance. Promotion is not a passing result and does not enable automation.</DialogDescription></DialogHeader><form onSubmit={submit} className="space-y-4"><fieldset disabled={busy} className="space-y-4">
    {suites.loading && <LoadingState label="Loading destination suites…" />}{suites.error && <ErrorState message={suites.error} onRetry={suites.refresh} />}<div className="grid gap-2"><Label htmlFor="discovery-destination">Destination regression suite</Label><select id="discovery-destination" required className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={suiteId} onChange={(event) => { setSuiteId(event.target.value); setError(null); }}><option value="">Choose an existing suite</option>{suites.data?.suites.filter((suite) => !suite.archived).map((suite) => <option key={suite.id} value={suite.id}>{suite.name}</option>)}</select></div>
    {suites.data && !suites.data.suites.some((suite) => !suite.archived) && <p className="text-sm text-muted-foreground">No active suites available. <Link href="/regression-suites" className="text-primary underline">Create a regression suite</Link>, then return to promote.</p>}{detail.loading && <LoadingState label="Loading suite revision…" />}{detail.error && <ErrorState message={detail.error} onRetry={detail.refresh} />}{detail.data && <p className="text-sm text-muted-foreground">{detail.data.suite.name} · current revision {detail.data.suite.revision}. Concurrent suite or discovery edits cause a revision conflict rather than overwriting changes.</p>}
    </fieldset>{error && <ErrorState message={error} onRetry={() => { void detail.refresh(); }} />}<div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !detail.data || !!detail.error || !!suites.error}><Workflow />{busy ? "Promoting…" : "Promote as disabled drafts"}</Button></div></form></DialogContent></Dialog>;
}
