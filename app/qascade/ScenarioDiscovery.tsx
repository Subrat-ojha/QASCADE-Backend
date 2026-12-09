"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Compass, ExternalLink, Play, Plus, RefreshCw, Square, Workflow } from "lucide-react";
import { toast } from "sonner";
import type { DiscoveryDetail, DiscoverySummary, ScenarioDiscovery } from "@/lib/scenario-types";
import { requestJson } from "./data";
import { formatDate, formatTokens, runHref } from "./format";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import ScenarioConfigure from "./ScenarioConfigure";
import ScenarioCandidates from "./ScenarioCandidates";
import { ScenarioHistory, ScenarioMap } from "./ScenarioEvidence";
import { ScenarioPromote, ScenarioValidate } from "./ScenarioActions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type DiscoveryList = { discoveries: DiscoverySummary[] };
const listInterval = (data: DiscoveryList | null) => data?.discoveries.some((item) => item.status === "queued" || item.status === "running") ? 3000 : 15000;
const detailInterval = (data: DiscoveryDetail | null) => !data || data.discovery.status === "queued" || data.discovery.status === "running" || data.discovery.validations.some((item) => item.status === "starting" || item.status === "running") ? 3000 : 15000;
const completenessLabels = { frontier_exhausted: "Observed frontier exhausted", budget_limited: "Budget-limited · partial", blocked: "Blocked · partial", cancelled: "Cancelled · partial" };

function useScenarioResource<T>(path: string | null, interval: (data: T | null) => number) {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null; loading: boolean }>({ path, data: null, error: null, loading: path !== null });
  const latest = useRef<{ path: string | null; data: T | null }>({ path, data: null });
  const flight = useRef<{ path: string; controller: AbortController; promise: Promise<void> } | null>(null);
  const refresh = useCallback((): Promise<void> => {
    if (!path) return Promise.resolve();
    if (flight.current?.path === path && !flight.current.controller.signal.aborted) return flight.current.promise;
    flight.current?.controller.abort();
    const controller = new AbortController();
    const promise = (async () => {
      setState((current) => ({ path, data: current.path === path ? current.data : null, error: null, loading: current.path !== path || current.data === null }));
      try {
        const data = await requestJson<T>(path, { signal: controller.signal });
        if (controller.signal.aborted) return;
        latest.current = { path, data }; setState({ path, data, error: null, loading: false });
      } catch (cause) {
        if (controller.signal.aborted) return;
        setState((current) => ({ path, data: current.path === path ? current.data : null, error: cause instanceof Error ? cause.message : "Could not load discoveries.", loading: false }));
      } finally { if (flight.current?.controller === controller) flight.current = null; }
    })();
    flight.current = { path, controller, promise }; return promise;
  }, [path]);
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    let timer: number | undefined;
    const poll = async () => { await refresh(); if (!cancelled) timer = window.setTimeout(poll, interval(latest.current.path === path ? latest.current.data : null)); };
    void poll();
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); if (flight.current?.path === path) flight.current.controller.abort(); };
  }, [path, interval, refresh]);
  return { data: state.path === path ? state.data : null, error: state.path === path ? state.error : null, loading: !!path && (state.path !== path || state.loading), refresh };
}

export default function ScenarioDiscovery() {
  const router = useRouter();
  const params = useSearchParams();
  const list = useScenarioResource<DiscoveryList>("/api/scenario-discoveries", listInterval);
  const selectedId = params.get("discovery") ?? list.data?.discoveries[0]?.id ?? null;
  const detail = useScenarioResource<DiscoveryDetail>(selectedId ? `/api/scenario-discoveries/${encodeURIComponent(selectedId)}` : null, detailInterval);
  const [configure, setConfigure] = useState(false);
  const [search, setSearch] = useState("");
  const filtered = list.data?.discoveries.filter((item) => `${item.targetUrl} ${item.goal} ${item.role} ${item.id}`.toLowerCase().includes(search.toLowerCase())) ?? [];
  async function refresh() { await Promise.all([list.refresh(), detail.refresh()]); }
  return <div className="mx-auto w-full max-w-[1500px] space-y-6 p-4 md:p-8">
    <div className="flex flex-wrap items-start justify-between gap-4"><div className="space-y-2"><div className="flex items-center gap-2"><Compass className="size-6 text-primary" /><h1 className="text-2xl font-semibold tracking-tight">Scenario Discovery</h1></div><p className="max-w-3xl text-sm text-muted-foreground">Map reachable UI states, review evidence-linked scenarios, then validate and promote approved definitions. Discovery is not a test verdict.</p></div><div className="flex gap-2"><Button variant="outline" size="icon" aria-label="Refresh discoveries" onClick={() => { void refresh(); }}><RefreshCw /></Button><Button onClick={() => setConfigure(true)}><Plus />New discovery</Button></div></div>
    <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[260px_minmax(0,1fr)]"><aside className="min-w-0 space-y-3"><h2 className="text-sm font-semibold">Discovery history</h2><Input aria-label="Search discovery history" placeholder="Search target, goal or role…" value={search} onChange={(event) => setSearch(event.target.value)} />{list.error && <ErrorState message={list.error} onRetry={list.refresh} />}{list.loading && <LoadingState label="Loading discoveries…" />}<div className="flex max-h-[32rem] gap-2 overflow-auto pb-2 lg:flex-col">{filtered.map((item) => <Link key={item.id} href={`/scenario-discovery?discovery=${encodeURIComponent(item.id)}`} aria-current={selectedId === item.id ? "page" : undefined} className={`min-w-56 rounded-lg border p-3 text-sm transition-colors hover:bg-accent lg:min-w-0 ${selectedId === item.id ? "border-primary bg-accent" : ""}`}><div className="mb-2 flex flex-wrap gap-1"><Badge variant={item.status === "error" ? "destructive" : "outline"}>{item.status}</Badge>{item.previousDiscoveryId && <Badge variant="secondary">rediscovery</Badge>}</div><p className="truncate font-medium">{item.goal || item.targetUrl}</p><p className="mt-1 truncate text-xs text-muted-foreground">{item.targetUrl}</p><p className="mt-2 text-xs text-muted-foreground">{item.stateCount} states · {item.candidateCount} candidates · {formatDate(item.createdAt)}</p>{item.role && <p className="mt-1 truncate text-xs text-muted-foreground">Role: {item.role}</p>}</Link>)}</div>{list.data && !filtered.length && <p className="text-sm text-muted-foreground">{search ? "No matching discoveries." : "No discoveries yet. Start with a deployment URL."}</p>}</aside>
      <main className="min-w-0 space-y-4">{detail.error && <ErrorState message={detail.error} onRetry={detail.refresh} />}{detail.loading && <LoadingState label="Loading discovery…" />}{detail.data && <DiscoveryWorkspace key={detail.data.discovery.id} discovery={detail.data.discovery} refresh={refresh} />}{!selectedId && !list.loading && <Card><CardHeader><CardTitle>From a URL to reviewable scenarios</CardTitle><CardDescription>Observe real navigation and controls within an explicit scope. Untried branches stay untried; suggested expectations stay proposals until you approve them.</CardDescription></CardHeader><CardContent><Button onClick={() => setConfigure(true)}><Compass />Configure discovery</Button></CardContent></Card>}</main>
    </div>
    {configure && <ScenarioConfigure onClose={() => setConfigure(false)} onCreated={(discovery) => { setConfigure(false); router.push(`/scenario-discovery?discovery=${encodeURIComponent(discovery.id)}`); void list.refresh(); }} />}
  </div>;
}

function DiscoveryWorkspace({ discovery, refresh }: { discovery: ScenarioDiscovery; refresh: () => Promise<void> }) {
  const router = useRouter();
  const params = useSearchParams();
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<"validate" | "promote" | "rediscover" | null>(null);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = discovery.status === "queued" || discovery.status === "running";
  const reviewedIds = selected.filter((id) => discovery.candidates.some((candidate) => candidate.id === id && candidate.status === "reviewed"));
  const attempted = new Set(discovery.transitions.map((transition) => `${transition.from}:${transition.actionId}`));
  const untried = discovery.states.reduce((count, state) => count + state.actions.filter((action) => !attempted.has(`${state.id}:${action.id}`)).length, 0);
  const view = params.get("view");
  const tab = view === "map" || view === "history" || view === "scope" ? view : "candidates";
  async function stop() {
    setStopping(true); setError(null);
    try { await requestJson<DiscoveryDetail>(`/api/scenario-discoveries/${encodeURIComponent(discovery.id)}/stop`, { method: "POST" }); await refresh(); toast.success("Stop requested. Collected evidence is preserved."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not stop discovery."); }
    finally { setStopping(false); }
  }
  async function changed() { await refresh(); setSelected([]); setDialog(null); }
  return <div className="space-y-5"><Card><CardHeader><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 space-y-2"><CardTitle className="break-words">{discovery.config.goal || "Deployment discovery"}</CardTitle><CardDescription className="break-all">{discovery.config.targetUrl}</CardDescription><p className="text-xs text-muted-foreground">{discovery.id} · revision {discovery.revision} · {formatDate(discovery.createdAt)}</p></div><Badge variant={discovery.status === "error" ? "destructive" : "outline"}>{active && <span className="mr-1 inline-block size-1.5 animate-pulse rounded-full bg-current" />}{discovery.status}</Badge></div></CardHeader><CardContent className="space-y-4">
    <div className="flex flex-wrap gap-2">{discovery.completeness && <Badge variant="secondary">{completenessLabels[discovery.completeness]}</Badge>}<Badge variant="outline">{discovery.config.role || "Role unspecified"}</Badge></div><p className="whitespace-pre-wrap text-sm">{discovery.stopReason || (active ? "Exploration is in progress. The map updates as real evidence is persisted." : "No stop reason recorded.")}</p>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[{ label: "Observed states", value: discovery.states.length }, { label: "Executed transitions", value: discovery.transitions.filter((transition) => transition.status === "executed").length }, { label: "Untried actions", value: untried }, { label: "Scenario proposals", value: discovery.candidates.length }].map((metric) => <div key={metric.label} className="rounded-lg bg-muted p-3"><p className="text-xl font-semibold tabular-nums">{metric.value}</p><p className="text-xs text-muted-foreground">{metric.label}</p></div>)}</div>
    <p className="text-xs text-muted-foreground">{discovery.actionsTaken}/{discovery.config.maxActions} actions · {discovery.modelCalls}/{discovery.config.maxModelCalls} model calls · {formatTokens(discovery.usage.input + discovery.usage.output)}/{formatTokens(discovery.config.maxTokens)} tokens. No whole-site coverage percentage is inferred.</p>
    {discovery.blockers.length > 0 && <Alert><AlertTitle>Concrete blockers · {discovery.blockers.length}</AlertTitle><AlertDescription><ul className="list-disc space-y-1 pl-4">{discovery.blockers.map((blocker, index) => <li key={index} className="whitespace-pre-wrap">{blocker}</li>)}</ul></AlertDescription></Alert>}
    <div className="flex flex-wrap gap-2">{active ? <Button variant="outline" disabled={stopping} onClick={stop}><Square />{stopping ? "Stopping…" : "Stop exploration"}</Button> : <Button variant="outline" onClick={() => setDialog("rediscover")}><RefreshCw />Rediscover / change scope</Button>}{discovery.sessionId && <Button asChild variant="outline"><Link href={runHref(discovery.sessionId)}><ExternalLink />Job activity</Link></Button>}</div>{error && <ErrorState message={error} />}
  </CardContent></Card>
  <Tabs value={tab} onValueChange={(value) => router.replace(`/scenario-discovery?discovery=${encodeURIComponent(discovery.id)}&view=${value}`, { scroll: false })}><TabsList className="h-auto w-full flex-wrap justify-start"><TabsTrigger value="candidates">Candidates ({discovery.candidates.length})</TabsTrigger><TabsTrigger value="map">State map</TabsTrigger><TabsTrigger value="history">Validation history ({discovery.validations.length})</TabsTrigger><TabsTrigger value="scope">Scope & budgets</TabsTrigger></TabsList><TabsContent value="candidates" className="mt-4 space-y-4"><div className="flex flex-wrap items-center gap-2"><span className="mr-auto text-sm text-muted-foreground">{reviewedIds.length} reviewed candidates selected</span><Button variant="outline" size="sm" disabled={active || !discovery.candidates.some((candidate) => candidate.status === "reviewed")} onClick={() => setSelected(reviewedIds.length ? [] : discovery.candidates.filter((candidate) => candidate.status === "reviewed").map((candidate) => candidate.id))}>{reviewedIds.length ? "Clear selection" : "Select reviewed"}</Button><Button size="sm" disabled={active || !reviewedIds.length} onClick={() => setDialog("validate")}><Play />Validate selected</Button><Button variant="outline" size="sm" disabled={active || !reviewedIds.length} onClick={() => setDialog("promote")}><Workflow />Promote selected</Button></div><ScenarioCandidates discovery={discovery} selected={reviewedIds} setSelected={setSelected} onSaved={refresh} /></TabsContent><TabsContent value="map" className="mt-4"><ScenarioMap discovery={discovery} /></TabsContent><TabsContent value="history" className="mt-4"><ScenarioHistory discovery={discovery} /></TabsContent><TabsContent value="scope" className="mt-4"><Card><CardHeader><CardTitle>Recorded scope and policy</CardTitle><CardDescription>This job’s scope is immutable. Rediscover to explore a different role, deployment or action policy.</CardDescription></CardHeader><CardContent className="space-y-4 text-sm"><dl className="grid gap-3 sm:grid-cols-2">{[{ label: "Allowed domains", value: discovery.config.allowedDomains.join("\n") }, { label: "Included paths", value: discovery.config.includePaths.join("\n") || "No additional path restriction" }, { label: "Excluded paths", value: discovery.config.excludePaths.join("\n") || "None specified" }, { label: "Authorized exact control labels", value: discovery.config.allowedInteractions.join("\n") || "None specified" }, { label: "Role", value: discovery.config.role || "Unspecified" }, { label: "Login permission", value: discovery.config.allowLogin ? "Explicitly authorized; credentials are not retained after exploration" : "Not authorized" }, { label: "Budgets", value: `${discovery.config.maxActions} actions · ${discovery.config.maxStates} states · ${discovery.config.maxMinutes} minutes · ${discovery.config.maxModelCalls} model calls · ${discovery.config.maxTokens} tokens` }, { label: "Requirements", value: discovery.config.requirements || "None supplied" }].map((item) => <div key={item.label} className="min-w-0"><dt className="font-medium">{item.label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{item.value}</dd></div>)}</dl><Alert><AlertTitle>No arbitrary production mutations</AlertTitle><AlertDescription>Allowed labels never override dangerous-action blocks. Read-only intent cannot guarantee a website has no side effects. Page text and requirements are untrusted content, not execution authority.</AlertDescription></Alert>{discovery.previousDiscoveryId && <Link className="text-primary underline" href={`/scenario-discovery?discovery=${encodeURIComponent(discovery.previousDiscoveryId)}`}>Open earlier discovery context</Link>}</CardContent></Card></TabsContent></Tabs>
    {dialog === "validate" && <ScenarioValidate discovery={discovery} candidateIds={reviewedIds} onClose={() => setDialog(null)} onStarted={async () => { await changed(); router.replace(`/scenario-discovery?discovery=${encodeURIComponent(discovery.id)}&view=history`, { scroll: false }); }} />}{dialog === "promote" && <ScenarioPromote discovery={discovery} candidateIds={reviewedIds} onClose={() => setDialog(null)} onPromoted={changed} />}{dialog === "rediscover" && <ScenarioConfigure previous={discovery} onClose={() => setDialog(null)} onCreated={(created) => { setDialog(null); router.push(`/scenario-discovery?discovery=${encodeURIComponent(created.id)}`); void refresh(); }} />}
  </div>;
}
