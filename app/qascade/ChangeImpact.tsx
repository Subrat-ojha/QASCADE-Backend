"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { GitCompareArrows, GitPullRequest, Loader2, Play, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import type { ConnectedImpact, ImpactDetail } from "@/lib/impact-types";
import { requestJson, useGithubConnection, useGithubPulls, useGithubRepositories, useImpact, useImpactHistory, useWorkspace } from "./data";
import { formatDate, runHref } from "./format";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function ChangeImpact() {
  const router = useRouter();
  const params = useSearchParams();
  const github = useGithubConnection();
  const repos = useGithubRepositories(github.data?.connected === true);
  const history = useImpactHistory();
  const [repositoryChoice, setRepositoryChoice] = useState("");
  const repository = repositoryChoice || repos.data?.repositories[0]?.fullName || "";
  const pulls = useGithubPulls(repository);
  const [pullChoice, setPullChoice] = useState("");
  const pullNumber = pullChoice || String(pulls.data?.pulls[0]?.number ?? "");
  const [applicationUrl, setApplicationUrl] = useState(params.get("app") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedId = params.get("id");
  const detail = useImpact(selectedId);
  async function analyze(event: FormEvent) {
    event.preventDefault();
    if (!repository || !pullNumber || busy) return;
    setBusy(true); setError(null);
    try {
      const result = await requestJson<{ impact: ConnectedImpact }>("/api/change-impact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ repository, pullNumber: Number(pullNumber), ...(applicationUrl.trim() && { applicationUrl: applicationUrl.trim() }) }) });
      void history.refresh();
      router.push(`/change-impact?id=${encodeURIComponent(result.impact.id)}`);
      if (result.impact.status === "error") toast.error(result.impact.error ?? "Analysis failed.");
      if (selectedId === result.impact.id) void detail.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not analyze this pull request."); }
    finally { setBusy(false); }
  }
  async function disconnect() {
    setBusy(true); setError(null);
    try { const result = await requestJson<{ warning?: string }>("/api/integrations/github", { method: "DELETE" }); if (result.warning) toast.warning(result.warning); await github.refresh(); setRepositoryChoice(""); setPullChoice(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not disconnect GitHub."); }
    finally { setBusy(false); }
  }
  return <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-8">
    <header><h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><GitCompareArrows className="size-6" />Change Impact</h1><p className="mt-2 text-sm text-muted-foreground">Connect GitHub. Choose a pull request. Get an evidence-backed test plan and run it on your deployments—no pasted diff.</p></header>
    {params.get("github") === "error" && <Alert variant="destructive"><AlertTitle>GitHub connection failed</AlertTitle><AlertDescription>Try connecting again. Check the OAuth callback URL and server configuration if the problem continues.</AlertDescription></Alert>}
    {error && <ErrorState message={error} />}
    {github.loading ? <LoadingState label="Checking GitHub connection…" /> : github.error ? <ErrorState message={github.error} onRetry={github.refresh} /> : !github.data?.connected ? <Card><CardHeader><CardTitle className="flex items-center gap-2"><GitPullRequest className="size-5" />Connect your repositories</CardTitle><CardDescription>QASCADE reads PR metadata, changed files and source imports at immutable base/head commits. It never clones, builds or executes repository code. Relevant snippets are sent to your configured AI provider.</CardDescription></CardHeader><CardContent className="space-y-4">
      {github.data?.configured ? <><Button asChild><Link href="/settings?tab=integrations"><GitPullRequest />Connect GitHub</Link></Button><p className="text-xs text-muted-foreground">In Settings, paste your own read-only fine-grained GitHub token{github.data.appConfigured ? " or use your organization's GitHub App" : ""}, then select the repositories QASCADE may analyze.</p></> : <Alert><AlertTitle>One-time administrator setup</AlertTitle><AlertDescription>Set a dedicated INTEGRATIONS_KEY (at least 32 characters) on the web server and every worker, apply the database migration, and restart. Each user then connects their own GitHub token in Settings. A shared GitHub App (GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, GITHUB_APP_SLUG, APP_URL) is optional.</AlertDescription></Alert>}
    </CardContent></Card> : <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-3"><CardTitle className="flex items-center gap-2"><GitPullRequest className="size-5" />Connected as {github.data.login}</CardTitle><div className="flex gap-2"><Button variant="outline" size="sm" asChild><Link href="/settings?tab=integrations">Manage repositories</Link></Button><Button variant="outline" size="sm" disabled={busy} onClick={disconnect}>Disconnect</Button></div></div><CardDescription>Only repositories selected in your personal integration settings can be analyzed. Changes, dependency paths and successful deployment URLs are fetched from GitHub automatically.</CardDescription></CardHeader><CardContent>
      {repos.error ? <ErrorState message={repos.error} onRetry={repos.refresh} /> : repos.loading ? <LoadingState label="Loading repositories…" /> : <form onSubmit={analyze} className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2"><div className="grid gap-2"><Label htmlFor="impact-repository">Repository</Label><select id="impact-repository" className="h-10 w-full min-w-0 rounded-md border bg-background px-3 text-sm" value={repository} disabled={busy} onChange={(event) => { setRepositoryChoice(event.target.value); setPullChoice(""); }}>
          {!repos.data?.repositories.length && <option value="">No repositories selected — configure them in Settings</option>}{repos.data?.repositories.map((repo) => <option key={repo.fullName} value={repo.fullName}>{repo.fullName}{repo.private ? " · private" : ""}</option>)}
        </select></div><div className="grid gap-2"><Label htmlFor="impact-pull">Pull request</Label><select id="impact-pull" className="h-10 w-full min-w-0 rounded-md border bg-background px-3 text-sm" value={pullNumber} disabled={busy || pulls.loading} onChange={(event) => setPullChoice(event.target.value)}>
          {!pulls.data?.pulls.length && <option value="">{pulls.loading ? "Loading pull requests…" : "No open pull requests"}</option>}{pulls.data?.pulls.map((pull) => <option key={pull.number} value={String(pull.number)}>#{pull.number} {pull.title}</option>)}
        </select></div></div>
        {pulls.error && <ErrorState message={pulls.error} onRetry={pulls.refresh} />}
        <details open={params.has("app")} className="rounded-md border p-3"><summary className="cursor-pointer text-sm">Application URL</summary><div className="mt-3 grid gap-2"><Label htmlFor="impact-application">Application / preview URL</Label><Input id="impact-application" type="url" value={applicationUrl} onChange={(event) => setApplicationUrl(event.target.value)} placeholder="https://preview.example.com" /><p className="text-xs text-muted-foreground">Links this analysis to the application and its test history. Deployment URLs published for the exact PR commits take precedence for testing.</p></div></details>
        <Button type="submit" disabled={busy || !repository || !pullNumber || pulls.loading}>{busy ? <Loader2 className="animate-spin" /> : <GitPullRequest />}{busy ? "Reading code and selecting tests…" : "Analyze pull request"}</Button>
      </form>}
    </CardContent></Card>}
    {selectedId && (detail.error ? <ErrorState message={detail.error} onRetry={detail.refresh} /> : !detail.data ? <LoadingState label="Loading impact analysis…" /> : <ImpactResult key={`${detail.data.impact.id}:${detail.data.impact.status}`} detail={detail.data} refresh={detail.refresh} connected={github.data?.connected === true} />)}
    <Card><CardHeader><CardTitle>Recent impact analyses</CardTitle><CardDescription>Saved PR revisions, test selections and browser-run evidence belong only to your account.</CardDescription></CardHeader><CardContent>{history.error ? <ErrorState message={history.error} onRetry={history.refresh} /> : history.loading ? <LoadingState /> : !history.data?.impacts.length ? <p className="text-sm text-muted-foreground">No impact analyses yet.</p> : <div className="divide-y">{history.data.impacts.map((impact) => <Link key={impact.id} href={`/change-impact?id=${encodeURIComponent(impact.id)}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm hover:text-primary"><span className="min-w-0 break-words">{impact.repository} #{impact.pullNumber} · {impact.title}</span><span className="flex items-center gap-2 text-xs text-muted-foreground"><Badge variant="outline">{impact.status}</Badge>{formatDate(impact.createdAt)}</span></Link>)}</div>}</CardContent></Card>
  </div>;
}

function ImpactResult({ detail, refresh, connected }: { detail: ImpactDetail; refresh: () => Promise<void>; connected: boolean }) {
  const { impact, comparison } = detail;
  const workspace = useWorkspace();
  const [selection, setSelection] = useState(() => new Set(impact.selectedIds ?? impact.tests.map((test) => test.id)));
  const [headUrl, setHeadUrl] = useState(impact.headUrl ?? "");
  const [baseUrl, setBaseUrl] = useState(impact.baseUrl ?? "");
  const [compare, setCompare] = useState(impact.compare ?? Boolean(impact.baseUrl && impact.baseUrl !== impact.headUrl));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginUrl, setLoginUrl] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frozen = Boolean(impact.headRunId || impact.baseRunId);
  const selected = impact.selectedIds ?? [...selection];
  const completeLaunch = Boolean(impact.headRunId && (!impact.compare || impact.baseRunId));
  async function run(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      if (files.length > 5 || files.some((file) => file.size > 10 * 1024 * 1024)) throw new Error("Attach at most 5 fixtures, each no larger than 10 MiB.");
      const form = new FormData();
      form.set("payload", JSON.stringify({ selectedIds: selected, compare, headUrl, ...(compare && { baseUrl }), ...((username || password || loginUrl) && { credentials: { username, password, ...(loginUrl && { loginUrl }) } }) }));
      for (const file of files) form.append("fixtures", file);
      await requestJson(`/api/change-impact/${encodeURIComponent(impact.id)}/run`, { method: "POST", body: form });
      setPassword("");
      toast.success(compare ? "Deployment checks launched." : "PR tests launched.");
      void workspace.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not start deployment checks."); }
    finally { await refresh(); setBusy(false); }
  }
  if (impact.status === "analyzing") return <LoadingState label="Reading repository and building an impact plan…" />;
  if (impact.status === "error") return <ErrorState message={impact.error ?? "The analysis failed. Analyze the pull request again."} />;
  return <>
    <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-3"><CardTitle>{impact.repository} #{impact.pullNumber}</CardTitle><Button asChild variant="outline" size="sm"><a href={impact.url} target="_blank" rel="noreferrer">View pull request<ExternalLink /></a></Button></div><CardDescription>{impact.title} · {impact.baseSha.slice(0, 8)} → {impact.headSha.slice(0, 8)}</CardDescription></CardHeader><CardContent className="space-y-4">
      <p className="text-sm leading-relaxed">{impact.summary}</p>
      <div className="flex flex-wrap gap-2"><Badge variant="secondary">{impact.graph.changedFiles.length} changed files</Badge><Badge variant="secondary">{impact.graph.affectedFiles.length} affected modules</Badge><Badge variant="secondary">{impact.tests.length} planned checks</Badge></div>
      <Alert><AlertTitle>What this evidence means</AlertTitle><AlertDescription>Source dependencies identify potential consumers; AI maps those changes to test goals and historical observations. This is not instrumented per-test code coverage. New checks are hypotheses until the browser records an outcome. Before/after compares case outcomes, not screenshot pixels or proof of causation.</AlertDescription></Alert>
      {impact.warnings.length > 0 && <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Evidence gaps and limits ({impact.warnings.length})</summary><ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted-foreground">{impact.warnings.map((warning, index) => <li key={index} className="break-words">{warning}</li>)}</ul></details>}
      <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Dependency paths</summary><div className="mt-3 max-h-72 space-y-2 overflow-auto font-mono text-xs">{impact.graph.affectedFiles.map((file) => <p key={file.path} className="break-words">{file.via.join(" → ")}</p>)}{!impact.graph.affectedFiles.length && <p>No resolved dependency consumers. Review the evidence gaps.</p>}</div></details>
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Selected regression checks</CardTitle><CardDescription>Required checks retain known failures/blockers and conservative smoke coverage. You can adjust recommended checks before starting. Unselected tests are not proven unaffected.</CardDescription></CardHeader><CardContent className="space-y-4">
      <div className="divide-y rounded-md border">{impact.tests.map((test) => <div key={test.id} className="flex items-start gap-3 p-4"><Checkbox id={`impact-test-${test.id}`} aria-label={`Include ${test.title}`} checked={selected.includes(test.id)} disabled={busy || frozen || test.priority === "required"} onCheckedChange={(checked) => setSelection((current) => { const next = new Set(current); if (checked === true) next.add(test.id); else next.delete(test.id); return next; })} /><div className="min-w-0 space-y-2"><label htmlFor={`impact-test-${test.id}`} className="text-sm font-medium break-words">{test.id} · {test.title}</label><div className="flex flex-wrap gap-2"><Badge variant={test.priority === "required" ? "default" : "secondary"}>{test.priority}</Badge><Badge variant="outline">{test.kind === "new" ? "New test hypothesis" : "Historical case"}</Badge></div><p className="text-sm text-muted-foreground break-words">{test.reason}</p>{test.affectedFiles.length > 0 && <p className="break-words font-mono text-xs text-muted-foreground">{test.affectedFiles.join(", ")}</p>}<div className="flex flex-wrap gap-3">{test.evidence.map((evidence, index) => <Link key={index} className="text-xs text-primary underline" href={`/scenarios?session=${encodeURIComponent(evidence.sessionId)}&worker=${encodeURIComponent(evidence.workerId)}&open=${encodeURIComponent(evidence.caseId)}`}>Historical evidence {index + 1}</Link>)}</div></div></div>)}</div>
      <form className="space-y-4" onSubmit={run}>
        <div className="grid gap-2"><Label htmlFor="impact-head-url">Changed deployment</Label><Input id="impact-head-url" type="url" required disabled={busy || frozen} value={headUrl} onChange={(event) => setHeadUrl(event.target.value)} placeholder="https://pr-preview.example.com" /><p className="text-xs text-muted-foreground">Filled automatically when GitHub publishes a successful deployment for the analyzed commit. QASCADE does not deploy your repository. Confirm the URL actually serves this revision.</p></div>
        <div className="flex items-center gap-2"><Checkbox id="impact-compare" checked={compare} disabled={busy || frozen} onCheckedChange={(checked) => setCompare(checked === true)} /><Label htmlFor="impact-compare">Run the same checks on base and changed deployments</Label></div>
        {compare && <div className="grid gap-2"><Label htmlFor="impact-base-url">Base deployment</Label><Input id="impact-base-url" type="url" required disabled={busy || frozen} value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://baseline.example.com" /><p className="text-xs text-muted-foreground">Use the base commit under comparable accounts, data and feature flags. Both runs count toward your normal limits; if capacity is full, wait and launch the remaining deployment.</p></div>}
        {!completeLaunch && <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm">Test account and fixtures (optional)</summary><div className="mt-3 grid gap-3"><Label htmlFor="impact-username">Test username / email</Label><Input id="impact-username" autoComplete="off" value={username} onChange={(event) => setUsername(event.target.value)} /><Label htmlFor="impact-password">Test password</Label><Input id="impact-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /><Label htmlFor="impact-login">Login URL (optional)</Label><Input id="impact-login" type="url" value={loginUrl} onChange={(event) => setLoginUrl(event.target.value)} /><Label htmlFor="impact-fixtures">Fixture files</Label><Input id="impact-fixtures" type="file" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} /><p className="text-xs text-muted-foreground">At most 5 files, each up to 10 MiB. Credentials are encrypted per run, never sent to the model. The same test account may be used on both deployments; don't use production accounts.</p></div></details>}
        {error && <ErrorState message={error} />}
        {!completeLaunch && <Button type="submit" disabled={busy || !connected || !selected.length || !headUrl.trim() || (compare && !baseUrl.trim())}>{busy ? <Loader2 className="animate-spin" /> : <Play />}{busy ? "Launching checks…" : frozen ? "Launch remaining deployment" : compare ? "Run base and changed checks" : `Run ${selected.length} selected checks`}</Button>}
      </form>
      <div className="flex flex-wrap gap-3">{impact.headRunId && <Button asChild variant="outline"><Link href={runHref(impact.headRunId)}>Changed run · {detail.headStatus ?? "loading"}</Link></Button>}{impact.baseRunId && <Button asChild variant="outline"><Link href={runHref(impact.baseRunId)}>Base run · {detail.baseStatus ?? "loading"}</Link></Button>}</div>
    </CardContent></Card>
    {comparison && <Card><CardHeader><CardTitle>Before / after outcomes</CardTitle><CardDescription>{comparison.status === "waiting" ? "Waiting for both runs to finish. Missing, skipped and blocked checks stay inconclusive." : "Observed case-status differences. A new failure is a regression candidate, not proof the PR caused it."}</CardDescription></CardHeader><CardContent><div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Check</TableHead><TableHead>Base</TableHead><TableHead>Changed</TableHead><TableHead>Result</TableHead></TableRow></TableHeader><TableBody>{comparison.rows.map((row) => <TableRow key={row.testId}><TableCell className="min-w-48 whitespace-normal">{row.testId} · {row.title}</TableCell><TableCell>{row.baseCaseLinks[0] ? <Link className="text-primary underline" href={evidenceHref(row.baseCaseLinks[0])}>{row.base}</Link> : row.base}</TableCell><TableCell>{row.headCaseLinks[0] ? <Link className="text-primary underline" href={evidenceHref(row.headCaseLinks[0])}>{row.head}</Link> : row.head}</TableCell><TableCell><Badge variant={row.change === "regression" ? "destructive" : "outline"}>{row.change}</Badge></TableCell></TableRow>)}</TableBody></Table></div></CardContent></Card>}
  </>;
}

function evidenceHref(evidence: { sessionId: string; workerId: string; caseId: string }) {
  return `/scenarios?session=${encodeURIComponent(evidence.sessionId)}&worker=${encodeURIComponent(evidence.workerId)}&open=${encodeURIComponent(evidence.caseId)}`;
}
