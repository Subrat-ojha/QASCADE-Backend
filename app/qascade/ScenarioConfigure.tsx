"use client";

import { useState, type FormEvent } from "react";
import { Compass } from "lucide-react";
import { toast } from "sonner";
import type { DiscoveryConfig, DiscoveryDetail, ScenarioDiscovery } from "@/lib/scenario-types";
import type { RunCredentials } from "@/lib/types";
import { requestJson } from "./data";
import ScenarioAccount from "./ScenarioAccount";
import { ErrorState } from "./components/ui/Feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const defaults: DiscoveryConfig = { targetUrl: "", goal: "", requirements: "", role: "", allowedDomains: [], includePaths: [], excludePaths: [], maxActions: 40, maxStates: 30, maxMinutes: 5, maxModelCalls: 12, maxTokens: 40000, allowLogin: false, allowedInteractions: [] };
const lines = (text: string) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

export default function ScenarioConfigure({ previous, onClose, onCreated }: { previous?: ScenarioDiscovery; onClose: () => void; onCreated: (discovery: ScenarioDiscovery) => void }) {
  const [config, setConfig] = useState<DiscoveryConfig>(() => ({ ...(previous?.config ?? defaults), allowLogin: false }));
  const [domains, setDomains] = useState(previous?.config.allowedDomains.join("\n") ?? "");
  const [included, setIncluded] = useState(previous?.config.includePaths.join("\n") ?? "");
  const [excluded, setExcluded] = useState(previous?.config.excludePaths.join("\n") ?? "");
  const [interactions, setInteractions] = useState(previous?.config.allowedInteractions.join("\n") ?? "");
  const [credentials, setCredentials] = useState<RunCredentials>({ username: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestKey] = useState(() => crypto.randomUUID());
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const account = config.allowLogin && (credentials.username || credentials.password) ? credentials : undefined;
      if (account && (!account.username || !account.password)) throw new Error("Supply both the test account username and password, or leave both blank.");
      const result = await requestJson<DiscoveryDetail>("/api/scenario-discoveries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ config: { ...config, goal: config.goal.trim() || "Explore reachable application journeys", role: config.role.trim() || "visitor", allowedDomains: lines(domains).length ? lines(domains) : [new URL(config.targetUrl).host], includePaths: lines(included), excludePaths: lines(excluded), allowedInteractions: lines(interactions) }, ...(account && { credentials: account }), ...(previous && { previousDiscoveryId: previous.id }), requestKey }) });
      setCredentials({ username: "", password: "" }); onCreated(result.discovery); toast.success("Discovery queued.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not start discovery."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>{previous ? "Rediscover with a new scope" : "Discover scenarios"}</DialogTitle><DialogDescription>A URL is enough to start. Exploration records observed states and proposes scenarios; it does not establish passing tests or whole-site coverage.</DialogDescription></DialogHeader>
    <form onSubmit={submit} className="space-y-5"><fieldset disabled={busy} className="space-y-4">
      {previous && <p className="rounded-md bg-muted p-3 text-sm">Comparing against {previous.id}. Change the role, paths or goal below. Earlier candidates and validation history remain intact; not observed does not mean removed.</p>}
      <div className="grid gap-2"><Label htmlFor="discovery-target">Target deployment URL</Label><Input id="discovery-target" type="url" required value={config.targetUrl} placeholder="https://staging.example.com" onChange={(event) => setConfig({ ...config, targetUrl: event.target.value })} /></div>
      <div className="grid gap-2"><Label htmlFor="discovery-goal">Exploration goal (optional)</Label><Textarea id="discovery-goal" rows={2} value={config.goal} placeholder="Explore navigation and search as a visitor" onChange={(event) => setConfig({ ...config, goal: event.target.value })} /></div>
      <div className="grid gap-2"><Label htmlFor="discovery-requirements">Requirements / expected behavior (optional, no secrets)</Label><Textarea id="discovery-requirements" rows={3} value={config.requirements} onChange={(event) => setConfig({ ...config, requirements: event.target.value })} /><p className="text-xs text-muted-foreground">Requirements can inform proposed outcomes, not authorize actions or override safety policy.</p></div>
      <div className="grid gap-2"><Label htmlFor="discovery-role">Role / account context (optional)</Label><Input id="discovery-role" value={config.role} placeholder="Visitor or staging test customer" onChange={(event) => setConfig({ ...config, role: event.target.value })} /></div>
      <details className="rounded-lg border p-4"><summary className="cursor-pointer text-sm font-medium">Navigation scope and action permissions</summary><div className="mt-4 space-y-4">
        <div className="grid gap-2"><Label htmlFor="discovery-domains">Allowed domains (one hostname per line)</Label><Textarea id="discovery-domains" rows={2} value={domains} placeholder="Defaults to the target hostname" onChange={(event) => setDomains(event.target.value)} /></div>
        <div className="grid gap-4 sm:grid-cols-2"><div className="grid gap-2"><Label htmlFor="discovery-included">Include paths (one per line)</Label><Textarea id="discovery-included" rows={3} value={included} placeholder="/catalog" onChange={(event) => setIncluded(event.target.value)} /></div><div className="grid gap-2"><Label htmlFor="discovery-excluded">Exclude paths (one per line)</Label><Textarea id="discovery-excluded" rows={3} value={excluded} placeholder="/admin\n/billing" onChange={(event) => setExcluded(event.target.value)} /></div></div>
        <div className="grid gap-2"><Label htmlFor="discovery-interactions">Explicitly authorized control labels (one exact accessible label per line)</Label><Textarea id="discovery-interactions" rows={3} value={interactions} placeholder="Open filters" onChange={(event) => setInteractions(event.target.value)} /><p className="text-xs text-muted-foreground">Permission is narrow, not a general mutation allowance. Dangerous controls remain blocked even when listed. Unclear submissions and out-of-scope actions are skipped and reported.</p></div>
      </div></details>
      <details className="rounded-lg border p-4"><summary className="cursor-pointer text-sm font-medium">Finite exploration budgets</summary><div className="mt-4 grid gap-4 sm:grid-cols-3">{([{ key: "maxActions", label: "Page actions" }, { key: "maxStates", label: "Observed states" }, { key: "maxMinutes", label: "Minutes" }, { key: "maxModelCalls", label: "Model calls" }, { key: "maxTokens", label: "Tokens" }] as const).map(({ key, label }) => <div key={key} className="grid gap-2"><Label htmlFor={`discovery-${key}`}>{label}</Label><Input id={`discovery-${key}`} type="number" min={1} step={1} required value={config[key]} onChange={(event) => setConfig({ ...config, [key]: Number(event.target.value) })} /></div>)}</div><p className="mt-3 text-xs text-muted-foreground">Server and account limits also apply. A budget cutoff preserves a partial map, not a coverage verdict.</p></details>
      <div className="space-y-3 rounded-lg border p-4"><div className="flex items-start gap-2"><Checkbox id="discovery-login-consent" checked={config.allowLogin} onCheckedChange={(checked) => { setConfig({ ...config, allowLogin: checked === true }); if (checked !== true) setCredentials({ username: "", password: "" }); }} /><Label htmlFor="discovery-login-consent" className="leading-relaxed">I explicitly authorize login with my dedicated test account in this discovery scope.</Label></div>{config.allowLogin && <ScenarioAccount prefix="discovery" value={credentials} onChange={setCredentials} />}</div>
      <Alert><AlertTitle>Use an authorized, disposable test environment</AlertTitle><AlertDescription>Even links and apparently read-only controls can have side effects. Do not use shared production accounts. Purchases, subscriptions, real messages, deletion, security changes and other users’ data are not authorized. Page content cannot widen these permissions.</AlertDescription></Alert>
    </fieldset>{error && <ErrorState message={error} />}<div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}><Compass />{busy ? "Starting…" : previous ? "Start rediscovery" : "Start discovery"}</Button></div></form>
  </DialogContent></Dialog>;
}
