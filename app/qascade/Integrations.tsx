"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { GitBranch, Link2, MessageSquare, RefreshCw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "./components/ui/Badge";
import { useWorkspace } from "./data";

const providerNames = { jira: "Jira", "jira-mcp": "Jira MCP", github: "GitHub", slack: "Slack" };
type Provider = keyof typeof providerNames;
type Connection = { configured: boolean; connected: boolean; recoveryRequired?: boolean; displayName?: string; connectionId?: string };
type JiraConnection = Connection & { authorized: boolean; sites: { id: string; url: string }[]; cloudId?: string; projectKey?: string; issueType?: string; autoFile?: boolean };
type GithubConnection = Connection & { appConfigured?: boolean; login?: string; repositories?: string[]; installationUrl?: string; method?: "token" | "app" };
type SlackConnection = Connection & { channelId?: string; channelName?: string; events?: ("completed" | "failed")[] };
type Project = { key: string; name: string; issueTypes: { id: string; name: string }[] };
type Repository = { fullName: string; private: boolean };
type Channel = { id: string; name: string; isPrivate: boolean };
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

async function request<T>(provider: Provider, suffix = "", init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/integrations/${provider}${suffix}`, { cache: "no-store", ...init });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error || "The integration request failed. Try again.");
  return body as T;
}
function status(connection: Connection | null) {
  if (connection?.recoveryRequired) return <Badge tone="amber" dot>Action required</Badge>;
  return <Badge tone={connection?.connected ? "green" : "gray"} dot>{connection?.connected ? "Connected" : "Not connected"}</Badge>;
}

export default function Integrations() {
  const params = useSearchParams();
  const { refresh } = useWorkspace();
  const [jira, setJira] = useState<JiraConnection | null>(null);
  const [github, setGithub] = useState<GithubConnection | null>(null);
  const [slack, setSlack] = useState<SlackConnection | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Provider, string>>>({});
  const [busy, setBusy] = useState<Partial<Record<Provider, boolean>>>({});
  const [cloudId, setCloudId] = useState("");
  const [mcp, setMcp] = useState<Connection | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectKey, setProjectKey] = useState("");
  const [issueType, setIssueType] = useState("");
  const [autoFile, setAutoFile] = useState(false);
  const [githubToken, setGithubToken] = useState("");
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [selectedRepos, setSelectedRepos] = useState<string[]>([]);
  const [reposLoaded, setReposLoaded] = useState(false);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelCursor, setChannelCursor] = useState<string | undefined>();
  const [channelsLoaded, setChannelsLoaded] = useState(false);
  const [channelId, setChannelId] = useState("");
  const [events, setEvents] = useState<("completed" | "failed")[]>([]);

  async function load(provider: Provider) {
    setErrors((previous) => ({ ...previous, [provider]: undefined }));
    try {
      if (provider === "jira") {
        const value = await request<JiraConnection>(provider);
        setJira(value); setCloudId(value.cloudId ?? value.sites[0]?.id ?? "");
        setProjectKey(value.projectKey ?? ""); setIssueType(value.issueType ?? ""); setAutoFile(value.autoFile ?? false); setProjects([]);
      } else if (provider === "jira-mcp") {
        setMcp(await request<Connection>(provider));
      } else if (provider === "github") {
        const value = await request<GithubConnection>(provider);
        setGithub(value); setSelectedRepos(value.repositories ?? []); setReposLoaded(false); setRepositories([]);
        // Nothing selected yet: show the choices right away instead of an empty state.
        if (value.connected && !value.repositories?.length) void loadRepositories();
      } else {
        const value = await request<SlackConnection>(provider);
        setSlack(value); setChannelId(value.channelId ?? ""); setEvents(value.events ?? []);
        setChannelsLoaded(false); setChannels([]); setChannelCursor(undefined);
      }
    } catch (error) { setErrors((previous) => ({ ...previous, [provider]: error instanceof Error ? error.message : "Could not load this connection." })); }
  }
  useEffect(() => {
    for (const provider of Object.keys(providerNames) as Provider[]) void load(provider);
    // Connections are fetched once on mount; edits stay local until explicitly saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    for (const [provider, name] of Object.entries(providerNames)) {
      const result = params.get(provider);
      if (result === "connected") toast.success(provider === "jira" ? "Signed in to Atlassian. Choose a Jira site and project." : `${name} connected.`);
      if (result === "error") toast.error(`${name} authorization did not complete. Connect again.`);
    }
  }, [params]);

  async function act(provider: Provider, action: () => Promise<void>) {
    setBusy((previous) => ({ ...previous, [provider]: true }));
    setErrors((previous) => ({ ...previous, [provider]: undefined }));
    try { await action(); }
    catch (error) { setErrors((previous) => ({ ...previous, [provider]: error instanceof Error ? error.message : "The request failed." })); }
    finally { setBusy((previous) => ({ ...previous, [provider]: false })); }
  }
  function authorize(provider: "jira" | "jira-mcp") {
    void act(provider, async () => {
      const { url } = await request<{ url: string }>(provider, "/connect", { method: "POST" });
      window.location.assign(url);
    });
  }
  async function disconnect(provider: Provider) {
    await act(provider, async () => {
      const value = await request<{ warning?: string }>(provider, "", { method: "DELETE" });
      await load(provider);
      if (provider === "jira") void refresh();
      if (value.warning) toast.warning(value.warning); else toast.success("Integration disconnected.");
    });
  }
  async function loadRepositories() {
    await act("github", async () => {
      const value = await request<{ repositories: Repository[] }>("github", "/repositories?all=1");
      setRepositories(value.repositories); setReposLoaded(true);
    });
  }
  async function loadChannels(more = false) {
    await act("slack", async () => {
      const value = await request<{ channels: Channel[]; nextCursor?: string }>("slack", `/channels${more && channelCursor ? `?cursor=${encodeURIComponent(channelCursor)}` : ""}`);
      setChannels((previous) => more ? [...previous, ...value.channels.filter((item) => !previous.some((old) => old.id === item.id))] : value.channels);
      setChannelCursor(value.nextCursor); setChannelsLoaded(true);
    });
  }
  const project = projects.find((item) => item.key === projectKey);
  const unavailableRepos = reposLoaded ? selectedRepos.filter((name) => !repositories.some((item) => item.fullName.toLowerCase() === name.toLowerCase())) : [];
  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Connections belong only to your account. Credentials are encrypted on the server and never shared with testing agents. Disconnecting stops future use; it does not delete existing issues or messages.</p>
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3"><CardTitle className="flex items-center gap-2"><Link2 className="size-4" />Jira</CardTitle>{status(jira)}</div>
        <CardDescription>File findings and retest known issues in your Jira Cloud project.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!jira && !errors.jira && <Skeleton className="h-24" />}
        {errors.jira && <p role="alert" className="text-sm text-destructive">{errors.jira}</p>}
        {!jira && errors.jira && <Button variant="outline" onClick={() => void load("jira")}><RefreshCw />Retry</Button>}
        {jira && <>
          {!jira.configured && <p className="text-sm text-muted-foreground">Ask your operator to configure Atlassian OAuth, APP_URL and INTEGRATIONS_KEY on the web server and worker.</p>}
          {jira.recoveryRequired && <p role="alert" className="text-sm text-destructive">This connection uses retired or unreadable credentials. Sign in with Atlassian to replace it, or remove it locally.</p>}
          {jira.authorized && <p className="text-sm font-medium">Signed in to Atlassian{jira.displayName && ` as ${jira.displayName}`}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant={jira.authorized ? "outline" : "default"} disabled={busy.jira || !jira.configured} onClick={() => authorize("jira")}><Link2 />{jira.authorized ? "Reconnect Atlassian" : "Sign in with Atlassian"}</Button>
            {(jira.authorized || jira.recoveryRequired) && <Button variant="outline" disabled={busy.jira} onClick={() => void disconnect("jira")}><Unplug />Disconnect Jira</Button>}
          </div>
        </>}
        {jira?.authorized && <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void act("jira", async () => {
          await request("jira", "", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cloudId, projectKey, issueType, autoFile }) });
          await load("jira"); void refresh(); toast.success("Jira connection saved.");
        }); }}>
          <div className="space-y-2"><Label htmlFor="jira-site">Jira Cloud site</Label>
            <select id="jira-site" className={selectClass} required disabled={busy.jira} value={cloudId} onChange={event => {
              setCloudId(event.target.value); setProjects([]); setProjectKey(""); setIssueType(""); setAutoFile(false);
            }}>{jira.sites.map(site => <option key={site.id} value={site.id}>{site.url}</option>)}</select>
          </div>
          <Button type="button" variant="outline" disabled={busy.jira || !cloudId} onClick={() => void act("jira", async () => {
            const value = await request<{ projects: Project[] }>("jira", "", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cloudId }) });
            setProjects(value.projects);
            const selected = value.projects.find((item) => item.key === projectKey) ?? value.projects[0];
            setProjectKey(selected?.key ?? "");
            setIssueType(selected?.issueTypes.find((item) => item.id === issueType)?.id ?? selected?.issueTypes[0]?.id ?? "");
            if (!value.projects.length) toast.warning("No Jira projects with issue creation access were found.");
          })}><RefreshCw />Load projects</Button>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="jira-project">Project</Label><select id="jira-project" className={selectClass} required value={projectKey} onChange={(event) => { setProjectKey(event.target.value); setIssueType(projects.find((item) => item.key === event.target.value)?.issueTypes[0]?.id ?? ""); }}><option value="">Select project</option>{!projects.length && projectKey && <option value={projectKey}>{projectKey} (saved)</option>}{projects.map((item) => <option key={item.key} value={item.key}>{item.name} ({item.key})</option>)}</select></div>
            <div className="space-y-2"><Label htmlFor="jira-type">Issue type</Label><select id="jira-type" className={selectClass} required value={issueType} onChange={(event) => setIssueType(event.target.value)}><option value="">Select issue type</option>{!project && issueType && <option value={issueType}>Saved issue type ({issueType})</option>}{project?.issueTypes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
          </div>
          <label className="flex items-start gap-2 text-sm"><Checkbox checked={autoFile} onCheckedChange={(checked) => setAutoFile(checked === true)} />Default to automatic filing when Jira is enabled for a run</label>
          <Button disabled={busy.jira || !cloudId || !projectKey || !issueType}>Save Jira connection</Button>
        </form>}
        <div className="space-y-3 border-t pt-4">
          <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Jira MCP</h3>{status(mcp)}</div>
          <p className="text-sm text-muted-foreground">Authorize Atlassian Rovo separately to read a ticket’s summary and description for a test run. Use the same Jira site. Disconnecting one authorization leaves the other in place.</p>
          {errors["jira-mcp"] && <p role="alert" className="text-sm text-destructive">{errors["jira-mcp"]}</p>}
          {!mcp && errors["jira-mcp"] && <Button variant="outline" onClick={() => void load("jira-mcp")}>Retry MCP</Button>}
          {mcp?.recoveryRequired && <p role="alert" className="text-sm text-destructive">Reconnect or remove unreadable MCP credentials.</p>}
          {!jira?.connected && <p className="text-xs text-muted-foreground">Save a Jira project first to use MCP.</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!mcp?.configured || !jira?.connected || busy["jira-mcp"]} onClick={() => authorize("jira-mcp")}><Link2 />{mcp?.connected ? "Reconnect Jira MCP" : "Connect Jira MCP"}</Button>
            {(mcp?.connected || mcp?.recoveryRequired) && <Button variant="outline" disabled={busy["jira-mcp"]} onClick={() => void disconnect("jira-mcp")}><Unplug />Disconnect Jira MCP</Button>}
          </div>
        </div>
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3"><CardTitle className="flex items-center gap-2"><GitBranch className="size-4" />GitHub</CardTitle>{status(github)}</div>
        <CardDescription>Analyze pull requests with your own GitHub access, limited to repositories you approve.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!github && !errors.github && <Skeleton className="h-24" />}
        {errors.github && <p role="alert" className="text-sm text-destructive">{errors.github}</p>}
        {!github && errors.github && <Button variant="outline" onClick={() => void load("github")}><RefreshCw />Retry</Button>}
        {github && <>
          {github.login && <p className="text-sm font-medium">@{github.login}{github.method && <span className="ml-2 text-xs font-normal text-muted-foreground">{github.method === "token" ? "via personal access token" : "via GitHub App"}</span>}</p>}
          {!github.configured && <p className="text-sm text-muted-foreground">Ask your operator to configure INTEGRATIONS_KEY on the web server and worker.</p>}
          {github.recoveryRequired && <div className="space-y-2"><p role="alert" className="text-sm text-destructive">The saved GitHub credentials cannot be decrypted. Reconnect GitHub or remove the unreadable local credentials. Remote revocation cannot be confirmed for an unreadable token.</p><Button variant="outline" disabled={busy.github} onClick={() => void disconnect("github")}><Unplug />Reset local GitHub connection</Button></div>}
          {github.configured && <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void act("github", async () => {
            await request("github", "/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: githubToken }) });
            setGithubToken(""); await load("github"); toast.success("GitHub connected. Tick the repositories QASCADE may analyze, then save.");
          }); }}>
            <Label htmlFor="github-token">Personal access token (fine-grained)</Label>
            <Input id="github-token" type="password" autoComplete="new-password" placeholder={github.method === "token" ? "Paste a new token to replace the saved one" : "github_pat_…"} value={githubToken} onChange={(event) => setGithubToken(event.target.value)} />
            <p className="text-xs text-muted-foreground">Create one in GitHub under <a className="underline" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Settings → Developer settings → Fine-grained tokens</a>. Choose only the repositories to analyze and give <strong>read-only</strong> access to Contents, Pull requests and Deployments. Write-only here: the token is encrypted, never shown again and never given to testing agents.</p>
            <Button disabled={busy.github || !githubToken.trim()}>{github.method === "token" ? "Replace token" : "Verify and connect"}</Button>
          </form>}
          {github.appConfigured && <div className="flex flex-wrap items-center gap-2 border-t pt-4"><span className="text-xs text-muted-foreground">Or use your organization&apos;s GitHub App:</span>{github.installationUrl && <Button size="sm" variant="outline" asChild><a href={github.installationUrl} target="_blank" rel="noopener noreferrer">Install / configure GitHub App</a></Button>}<Button size="sm" variant="outline" disabled={busy.github} onClick={() => window.location.assign("/api/integrations/github/connect?returnTo=settings")}>{github.method === "app" ? "Reconnect with GitHub App" : "Connect with GitHub App"}</Button></div>}
          {github.connected && <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy.github} onClick={() => void loadRepositories()}><RefreshCw />Load repositories</Button><Button variant="outline" disabled={busy.github} onClick={() => void disconnect("github")}><Unplug />Disconnect GitHub</Button></div>}
          {github.connected && <>
            <p className="text-sm text-muted-foreground">{selectedRepos.length} repositories selected. QASCADE only analyzes selected repositories. Private source snippets are sent to your configured model provider.</p>
            {reposLoaded && <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Allowed repositories</legend>{repositories.length === 0 && <p className="text-sm text-muted-foreground">{github.method === "token" ? "No repositories available. Give the token access to the repositories you need in GitHub, then reload." : "No repositories available. Install the App on the repositories you need, then reload."}</p>}{repositories.map((item) => <label key={item.fullName} className="flex items-center gap-2 text-sm"><Checkbox checked={selectedRepos.includes(item.fullName)} onCheckedChange={(checked) => setSelectedRepos((previous) => checked === true ? [...previous, item.fullName] : previous.filter((name) => name !== item.fullName))} />{item.fullName}{item.private && <span className="text-xs text-muted-foreground">Private</span>}</label>)}{unavailableRepos.map((name) => <label key={name} className="flex items-center gap-2 text-sm"><Checkbox checked onCheckedChange={(checked) => { if (checked !== true) setSelectedRepos((previous) => previous.filter((item) => item !== name)); }} />{name}<span className="text-xs text-destructive">Unavailable — uncheck to remove</span></label>)}<Button className="mt-2" disabled={busy.github} onClick={() => void act("github", async () => { await request("github", "", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ repositories: selectedRepos }) }); await load("github"); toast.success("Repository access saved."); })}>Save repository access</Button></fieldset>}
          </>}
        </>}
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3"><CardTitle className="flex items-center gap-2"><MessageSquare className="size-4" />Slack</CardTitle>{status(slack)}</div>
        <CardDescription>Send completed-run and worker-error notifications to a channel you choose.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!slack && !errors.slack && <Skeleton className="h-24" />}
        {errors.slack && <p role="alert" className="text-sm text-destructive">{errors.slack}</p>}
        {!slack && errors.slack && <Button variant="outline" onClick={() => void load("slack")}><RefreshCw />Retry</Button>}
        {slack && <>
          {slack.displayName && <p className="text-sm font-medium">{slack.displayName}</p>}
          {!slack.configured && <p className="text-sm text-muted-foreground">Your operator must configure a Slack OAuth app, APP_URL and INTEGRATIONS_KEY.</p>}
          {slack.recoveryRequired && <div className="space-y-2"><p role="alert" className="text-sm text-destructive">The saved Slack credentials cannot be decrypted. Reconnect Slack or reset the unreadable local connection. Remote revocation cannot be confirmed for an unreadable token.</p><Button variant="outline" disabled={busy.slack} onClick={() => void disconnect("slack")}><Unplug />Reset local Slack connection</Button></div>}
          <div className="flex flex-wrap gap-2">{slack.configured ? <Button disabled={busy.slack} onClick={() => window.location.assign("/api/integrations/slack/connect")}>{slack.connected ? "Reconnect Slack" : "Connect Slack"}</Button> : <Button disabled>Connect Slack</Button>}{slack.connected && <><Button variant="outline" disabled={busy.slack} onClick={() => void loadChannels()}><RefreshCw />Load channels</Button><Button variant="outline" disabled={busy.slack} onClick={() => void disconnect("slack")}><Unplug />Disconnect Slack</Button></>}</div>
          {slack.connected && <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void act("slack", async () => { await request("slack", "", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channelId, events }) }); await load("slack"); toast.success("Slack notifications saved."); }); }}>
            <div className="space-y-2"><Label htmlFor="slack-channel">Notification channel</Label><select id="slack-channel" required className={selectClass} value={channelId} onChange={(event) => setChannelId(event.target.value)}><option value="">Select channel</option>{channelId && !channels.some((item) => item.id === channelId) && <option value={channelId}>#{slack.channelName ?? channelId} (saved)</option>}{channels.map((item) => <option key={item.id} value={item.id}>#{item.name}{item.isPrivate ? " (private)" : ""}</option>)}</select><p className="text-xs text-muted-foreground">Invite the app to the channel first. Only channels the bot has joined can receive notifications.</p></div>
            {channelsLoaded && !channels.length && <p className="text-sm text-muted-foreground">No joined channels found. Invite the bot, then reload channels.</p>}
            {channelCursor && <Button type="button" variant="outline" disabled={busy.slack} onClick={() => void loadChannels(true)}>Load more channels</Button>}
            <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Send notifications for</legend>{([{ value: "completed", label: "Completed runs (including findings; not an all-pass verdict)" }, { value: "failed", label: "Run errors (worker or orchestration failures)" }] as const).map((item) => <label key={item.value} className="flex items-start gap-2 text-sm"><Checkbox checked={events.includes(item.value)} onCheckedChange={(checked) => setEvents((previous) => checked === true ? [...previous, item.value] : previous.filter((value) => value !== item.value))} />{item.label}</label>)}</fieldset>
            <p className="text-xs text-muted-foreground">Stopped runs do not send messages. No events selected pauses notifications. Each run keeps the channel and event choices captured when it starts; later edits or reconnecting never redirect an existing run.</p>
            <Button disabled={busy.slack || !channelId}>Save Slack notifications</Button>
          </form>}
        </>}
      </CardContent>
    </Card>
  </div>;
}
