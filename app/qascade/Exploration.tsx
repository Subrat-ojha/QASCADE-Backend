"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowUpRight, BookOpen, ChevronDown, ClipboardCheck, Globe, KeyRound, ListChecks, MessageSquarePlus, Paperclip, RotateCcw, ShieldCheck, Sparkles, X } from "lucide-react";
import { cn } from "cn";
import { createRun, useKnowledgeList, useSession, useWorkspace, type JiraRunRequest } from "./data";
import { relativeTime, runHref, runTitle } from "./format";
import { LogoMark } from "./components/ui/Logo";
import { Badge, StatusBadge } from "./components/ui/Badge";
import { ErrorState } from "./components/ui/Feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { SendButton } from "@/components/ui/xevrion-send-button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { targetUrls } from "@/lib/targets";
import { KNOWLEDGE_SECTIONS } from "@/lib/knowledge-model";

const hostOf = (url: string | undefined) => { try { return url ? new URL(url).host : ""; } catch { return ""; } };

type AccountFields = { username: string; password: string; loginUrl: string; notes: string };
const emptyAccount: AccountFields = { username: "", password: "", loginUrl: "", notes: "" };
const noJira: JiraRunRequest = { retestKnown: false, autoFile: false, label: "" };

const prompts = [
  { title: "Explore the main user flows", prompt: "Explore the main user-facing flows. Check navigation, forms, and clear success or error feedback. Do not submit purchases or perform destructive actions." },
  { title: "Test sign-in and validation", prompt: "Test the sign-in form with valid and invalid input. Check field validation, error messages, and keyboard accessibility. Do not change account credentials." },
  { title: "Review mobile navigation", prompt: "Inspect navigation and key pages at desktop and mobile widths. Report clipped content, inaccessible controls, or broken responsive behavior." },
  { title: "Check a checkout journey safely", prompt: "Review the cart and checkout flow through the last step before placing an order. Do not submit an order or enter real personal or payment data." },
];

export default function Exploration() {
  const router = useRouter();
  const params = useSearchParams();
  const from = params.get("from");
  const note = params.get("note");
  const source = useSession(from);
  const { sessions, runtime, loading, error, runtimeError, refresh } = useWorkspace();
  const [message, setMessage] = useState(() => from ? "" : targetUrls(params.get("app") ?? "")[0] ?? "");
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  const [askForTarget, setAskForTarget] = useState(false);
  const [starting, setStarting] = useState(false);
  const [reviewStrategy, setReviewStrategy] = useState(false);
  const [useMemory, setUseMemory] = useState(false);
  const [sent, setSent] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [accountOpen, setAccountOpen] = useState(false);
  const [account, setAccount] = useState<AccountFields>(emptyAccount);
  const [jiraOpen, setJiraOpen] = useState(false);
  const [jira, setJira] = useState<JiraRunRequest>(noJira);
  const [jiraEnabled, setJiraEnabled] = useState(false);
  const knowledgeList = useKnowledgeList();
  const knowledgeBases = knowledgeList.data?.knowledge ?? [];
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [qaOptionsOpen, setQaOptionsOpen] = useState(false);
  const [knowledgeId, setKnowledgeId] = useState("");
  const knowledge = knowledgeBases.find((item) => item.id === knowledgeId);
  function updateJira(next: JiraRunRequest) {
    setJira(next);
    setStartError(null);
  }
  const jiraProject = runtime?.jira.configured ? runtime.jira.projectKey : undefined;
  const issueKey = jira.issueKey?.trim().toUpperCase();
  const jiraOn = Boolean(issueKey || (jiraEnabled && (jira.retestKnown || jira.autoFile)));
  const copied = useRef<string | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const fixtureInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!from || !source.session || copied.current === from) return;
    copied.current = from;
    setMessage(note?.trim() ? `${source.session.prompt}\n\nFollow-up instructions:\n${note.trim()}` : source.session.prompt);
    // A follow-up keeps the knowledge base of the run it continues (its latest revision).
    if (source.session.knowledge) setKnowledgeId(source.session.knowledge.id);
  }, [from, note, source.session]);


  const targets = targetUrls(message);
  const ready = !!runtime?.configured && !!message.trim() && !starting && !(from && source.loading);
  const recent = sessions.slice(0, 12);


  function newTest() {
    copied.current = null;
    setMessage("");
    setSent(false);
    setSelectedTarget(null);
    setAskForTarget(false);
    setStartError(null);
    setFiles([]);
    setAccount(emptyAccount);
    setAccountOpen(false);
    setJiraEnabled(false);
    setJira(noJira);
    setReviewStrategy(false);
    setUseMemory(false);
    setKnowledgeId("");
    setKnowledgeOpen(false);
    setQaOptionsOpen(false);
    router.replace("/exploration");
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const next = [...files, ...Array.from(list)];
    if (next.length > 5) { setStartError("Attach at most 5 fixture files to a run."); return; }
    if (next.some((file) => file.size > 10 * 1024 * 1024)) { setStartError("Each fixture must be 10 MiB or smaller."); return; }
    setFiles(next);
    setStartError(null);
  }

  function removeFile(index: number) {
    setFiles(files.filter((_, position) => position !== index));
  }

  function choosePrompt(value: string) {
    setMessage(value);
    setSelectedTarget(null);
    setAskForTarget(false);
    setStartError(null);
    requestAnimationFrame(() => composer.current?.focus());
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    const target = selectedTarget ?? targets[0];
    if (!target) {
      setAskForTarget(true);
      return;
    }
    if (targets.length > 1 && !selectedTarget) {
      setAskForTarget(true);
      return;
    }
    const accountUsed = Object.values(account).some((value) => value.trim());
    if (accountUsed && (!account.username.trim() || !account.password)) {
      setAccountOpen(true);
      setStartError("Enter both the username or email and the password for the test account, or clear it.");
      return;
    }
    if (account.loginUrl.trim() && !/^https?:\/\/\S+$/i.test(account.loginUrl.trim())) {
      setAccountOpen(true);
      setStartError("The login page must be a full URL starting with https://.");
      return;
    }
    const jiraLabel = jiraEnabled ? jira.label?.trim() ?? "" : "";
    if (jiraOn && jiraLabel && !/^[A-Za-z0-9_.-]{1,64}$/.test(jiraLabel)) {
      setJiraOpen(true);
      setStartError("Jira labels may contain only letters, digits, dot, dash and underscore (no spaces).");
      return;
    }
    setStarting(true);
    setAskForTarget(false);
    setStartError(null);
    if (files.length > 5) { setStarting(false); setStartError("Attach at most 5 fixture files to a run."); return; }
    if (files.some((file) => file.size > 10 * 1024 * 1024)) { setStarting(false); setStartError("Each fixture must be 10 MiB or smaller."); return; }
    try {
      const credentials = accountUsed
        ? { username: account.username.trim(), password: account.password, ...(account.loginUrl.trim() && { loginUrl: account.loginUrl.trim() }), ...(account.notes.trim() && { notes: account.notes.trim() }) }
        : undefined;
      const jiraRequest = jiraOn ? { retestKnown: jiraEnabled && jira.retestKnown, autoFile: jiraEnabled && jira.autoFile, ...(jiraLabel && { label: jiraLabel }), ...(issueKey && { issueKey }) } : undefined;
      const run = await createRun(`${target}\n\n${message.trim()}`, undefined, files, credentials, jiraRequest, knowledge?.id, reviewStrategy, useMemory);
      setSent(true);
      void refresh();
      router.push(runHref(run.id));
    } catch (cause) {
      setStartError(cause instanceof Error ? cause.message : "The testing run could not be started.");
      setStarting(false);
    }
  }

  const hasAccount = Boolean(account.username.trim() && account.password);

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      <aside className="hidden w-[260px] shrink-0 flex-col border-r bg-muted/30 md:flex">
        <div className="p-3">
          <Button onClick={newTest} disabled={starting} className="w-full"><MessageSquarePlus />New test run</Button>
        </div>
        <div className="px-4 pt-2 pb-1.5 text-xs font-medium text-muted-foreground">Recent test runs</div>
        <ScrollArea className="min-h-0 flex-1">
          <nav aria-label="Recent test runs" className="px-2 pb-3">
            {loading && !recent.length
              ? <div className="space-y-2 p-1">{[0, 1, 2, 3].map((key) => <Skeleton key={key} className="h-[68px] w-full rounded-lg" />)}</div>
              : error ? <div className="p-1"><ErrorState message={error} onRetry={() => void refresh()} /></div>
              : !recent.length ? <p className="px-3 py-6 text-center text-xs leading-relaxed text-muted-foreground">No test runs yet. Your runs will appear here.</p>
              : recent.map((run) => (
                <Link key={run.id} href={runHref(run.id)} className="mb-1 block rounded-lg px-3 py-2.5 transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50">
                  <span className="block truncate text-sm font-medium">{runTitle(run.prompt)}</span>
                  <span className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground"><StatusBadge status={run.status} />{relativeTime(run.createdAt)}</span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">{run.bugs} reported {run.bugs === 1 ? "finding" : "findings"}</span>
                </Link>
              ))}
          </nav>
        </ScrollArea>
        <p className="border-t px-4 py-3 text-xs leading-relaxed text-muted-foreground">Open a run to review its agents, cases, findings, activity and evidence.</p>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[860px] flex-1 flex-col items-center justify-center px-4 py-10 sm:px-8">
            <div className="mb-5" role="img" aria-label="Qascade"><LogoMark className="h-14 w-20" /></div>
            <h1 className="text-center text-3xl font-semibold tracking-tight">What should we test?</h1>
            <p className="mt-2 max-w-xl text-center text-sm leading-relaxed text-muted-foreground">Type the flows to check and include the site URL. Review your request, then let QASCADE test it in real browsers.</p>
            {from && (
              <Alert className="mt-6 w-full max-w-2xl border-primary/20 bg-primary/5">
                <RotateCcw />
                <AlertTitle>Follow-up run</AlertTitle>
                <AlertDescription>{source.loading ? "Loading the earlier run brief…" : source.error ? <ErrorState message={source.error} onRetry={() => void source.refresh()} /> : <>This reuses the earlier run&apos;s brief to start a <strong>new</strong> test. The plan and findings are generated again; nothing is replayed.</>}</AlertDescription>
              </Alert>
            )}

            <div className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label="Example testing requests">
              {prompts.map((item) => (
                <button key={item.title} type="button" disabled={starting} onClick={() => choosePrompt(item.prompt)} className="group flex min-h-[64px] items-start gap-3 rounded-xl border bg-card px-4 py-3 text-left shadow-xs transition-all outline-none hover:-translate-y-px hover:border-primary/40 hover:shadow-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 text-sm">{item.title}</span>
                  <ArrowUpRight className="size-4 shrink-0 text-muted-foreground/50 transition-colors group-hover:text-primary" />
                </button>
              ))}
            </div>
          </div>

          <div className="sticky bottom-0 w-full shrink-0 bg-gradient-to-t from-background via-background to-background/0 px-4 pt-4 pb-4 sm:px-8">
            <div className="mx-auto max-w-[860px] space-y-2">
              {runtimeError && <ErrorState message={runtimeError} onRetry={() => void refresh()} />}
              {startError && <Alert variant="destructive"><AlertCircle /><AlertDescription>{startError}</AlertDescription></Alert>}
              {askForTarget && (
                <Alert className="border-primary/30 bg-primary/5" aria-live="polite">
                  <Globe />
                  <AlertTitle>{targets.length > 1 ? "Which application should I test?" : "Which application URL should I test?"}</AlertTitle>
                  <AlertDescription>
                    {targets.length > 1
                      ? <div className="mt-1 flex flex-wrap gap-2">{targets.map((target) => <Button key={target} variant="outline" size="sm" onClick={() => { setSelectedTarget(target); setAskForTarget(false); }}>{new URL(target).host}</Button>)}</div>
                      : <p>Add the site&apos;s URL anywhere in your request, then send it again.</p>}
                  </AlertDescription>
                </Alert>
              )}
              {runtime && !runtime.configured && <Alert className="border-amber-500/30 bg-amber-500/5 text-amber-800 dark:text-amber-300"><AlertCircle /><AlertDescription className="text-inherit">A model provider is not configured on the server. Ask the workspace operator to configure it before starting a run.</AlertDescription></Alert>}

              <form onSubmit={start} className="relative rounded-2xl border bg-card shadow-lg shadow-black/5 transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30">
                <Label htmlFor="test-request" className="sr-only">Testing request and optional application URL</Label>
                <Textarea ref={composer} id="test-request" required rows={3} className="max-h-56 min-h-[112px] resize-none rounded-none border-0 bg-transparent px-4 pt-4 text-[15px] leading-relaxed shadow-none focus-visible:ring-0 dark:bg-transparent" placeholder="e.g. Test sign-up and the onboarding wizard on https://app.example.com — skip payments." value={message} onChange={(event) => { setMessage(event.target.value); setSelectedTarget(null); setAskForTarget(false); setStartError(null); }} onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} disabled={starting} />
                {files.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2">
                    {files.map((file, index) => (
                      <span key={`${file.name}-${index}`} className="inline-flex max-w-full items-center gap-1.5 rounded-md border bg-muted/60 py-0.5 pr-1 pl-2 text-xs">
                        <Paperclip className="size-3 shrink-0 text-muted-foreground" /><span className="max-w-[200px] truncate">{file.name}</span>
                        <Button type="button" variant="ghost" size="icon-xs" onClick={() => removeFile(index)} aria-label={`Remove ${file.name}`} className="hover:text-destructive"><X /></Button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1 rounded-b-2xl border-t bg-muted/30 px-2 py-2">
                  <Tooltip>
                    <TooltipTrigger asChild><Button type="button" variant="ghost" size="sm" onClick={() => fixtureInput.current?.click()} disabled={starting} className="text-muted-foreground"><Paperclip />Fixtures{files.length > 0 && <span className="tabular-nums">· {files.length}</span>}</Button></TooltipTrigger>
                    <TooltipContent>Attach up to 5 files (10 MiB each) for this run only</TooltipContent>
                  </Tooltip>
                  <input ref={fixtureInput} type="file" multiple className="sr-only" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
                  <Button type="button" variant="ghost" size="sm" aria-expanded={accountOpen} aria-controls="test-account" onClick={() => setAccountOpen((open) => !open)} disabled={starting} className={cn("text-muted-foreground", accountOpen && "bg-accent text-foreground")}>
                    <KeyRound />Test account{hasAccount && <span className="size-1.5 rounded-full bg-emerald-500" aria-label="added" />}<ChevronDown className={cn("transition-transform", accountOpen && "rotate-180")} />
                  </Button>
                  <Button type="button" variant="ghost" size="sm" aria-expanded={knowledgeOpen} aria-controls="knowledge-run" onClick={() => setKnowledgeOpen((open) => !open)} disabled={starting} className={cn("text-muted-foreground", knowledgeOpen && "bg-accent text-foreground")}>
                    <BookOpen />Knowledge{knowledge && <span className="size-1.5 rounded-full bg-emerald-500" aria-label="attached" />}<ChevronDown className={cn("transition-transform", knowledgeOpen && "rotate-180")} />
                  </Button>
                  <Button type="button" variant="ghost" size="sm" aria-expanded={qaOptionsOpen} aria-controls="qa-options" onClick={() => setQaOptionsOpen((open) => !open)} disabled={starting} className={cn("text-muted-foreground", qaOptionsOpen && "bg-accent text-foreground")}>
                    <ClipboardCheck />QA options{(reviewStrategy || useMemory) && <span className="size-1.5 rounded-full bg-emerald-500" aria-label="enabled" />}<ChevronDown className={cn("transition-transform", qaOptionsOpen && "rotate-180")} />
                  </Button>
                  {jiraProject && (
                    <Button type="button" variant="ghost" size="sm" aria-expanded={jiraOpen} aria-controls="jira-run" onClick={() => setJiraOpen((open) => !open)} disabled={starting} className={cn("text-muted-foreground", jiraOpen && "bg-accent text-foreground")}>
                      <ListChecks />Jira{issueKey && <span className="max-w-32 truncate">{issueKey}</span>}{jiraOn && <span className="size-1.5 rounded-full bg-emerald-500" aria-label="on" />}<ChevronDown className={cn("transition-transform", jiraOpen && "rotate-180")} />
                    </Button>
                  )}
                  <span className="flex-1" />
                  {selectedTarget && <Badge tone="blue" className="hidden max-w-[200px] sm:inline-flex"><Globe className="size-3" /><span className="truncate">{new URL(selectedTarget).host}</span></Badge>}
                  <span className="hidden text-xs text-muted-foreground lg:inline">Ctrl ↵ to send</span>
                  <SendButton type="submit" label="Send testing request" iconOnly status={sent ? "sent" : starting ? "sending" : "idle"} disabled={!ready} className="ml-auto size-9 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90" />
                </div>
                <Collapsible open={knowledgeOpen} onOpenChange={setKnowledgeOpen}>
                  <CollapsibleContent>
                    <fieldset id="knowledge-run" disabled={starting} className="space-y-3 border-t px-4 py-4">
                      <legend className="sr-only">Knowledge base</legend>
                      <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
                        <BookOpen className="mt-px size-4 shrink-0 text-primary" />
                        <p>Attach your knowledge base for this application. The agents plan test cases against its requirement IDs and judge results against its business rules, workflows and roles. Behaviour it doesn&apos;t cover is reported as unspecified instead of guessed. The run keeps a copy of the current revision.</p>
                      </div>
                      {knowledgeList.error ? <p className="text-xs text-destructive">Could not load knowledge bases: {knowledgeList.error}</p>
                        : !knowledgeBases.length ? <p className="text-sm text-muted-foreground">{knowledgeList.loading ? "Loading knowledge bases…" : <>No knowledge bases yet. <Link href="/knowledge" className="font-medium text-primary underline-offset-2 hover:underline">Create one</Link> with your requirements, rules and workflows.</>}</p>
                        : <div className="grid gap-1.5 sm:max-w-md">
                            <Label htmlFor="knowledge-select">Knowledge base</Label>
                            <select id="knowledge-select" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" value={knowledgeId} onChange={(event) => { setKnowledgeId(event.target.value); setStartError(null); }}>
                              <option value="">None</option>
                              {knowledgeBases.map((item) => {
                                const host = hostOf(item.appUrl);
                                const matches = Boolean(host && hostOf(selectedTarget ?? targets[0]) === host);
                                return <option key={item.id} value={item.id}>{item.name} · {item.requirementCount} requirements{matches ? " · matches this site" : ""}</option>;
                              })}
                            </select>
                            {knowledge && <span className="text-xs text-muted-foreground">Revision {knowledge.revision} · {knowledge.filledSections} of {KNOWLEDGE_SECTIONS.length} sections filled. <Link href={`/knowledge?kb=${encodeURIComponent(knowledge.id)}`} className="text-primary underline-offset-2 hover:underline">Review it</Link></span>}
                          </div>}
                    </fieldset>
                  </CollapsibleContent>
                </Collapsible>
                <Collapsible open={qaOptionsOpen} onOpenChange={setQaOptionsOpen}>
                  <CollapsibleContent>
                    <fieldset id="qa-options" disabled={starting} className="space-y-3 border-t px-4 py-4">
                      <legend className="sr-only">QA options</legend>
                      <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
                        <ClipboardCheck className="mt-px size-4 shrink-0 text-primary" />
                        <p>Choose optional QA assistance for this run. These controls do not change the requested test scope.</p>
                      </div>
                      <label className="flex items-start gap-2 text-sm">
                        <Checkbox className="mt-0.5" checked={reviewStrategy} onCheckedChange={value => setReviewStrategy(value === true)} />
                        <span>Review QA strategy before testing<span className="block text-xs text-muted-foreground">After initial browser discovery, pause up to 10 minutes for your answers and approval.</span></span>
                      </label>
                      <label className="flex items-start gap-2 text-sm">
                        <Checkbox className="mt-0.5" checked={useMemory} onCheckedChange={value => setUseMemory(value === true)} />
                        <span>Use QA memory<span className="block text-xs text-muted-foreground">Sends matching past workflows, verified findings and testing techniques to the planner. Origin and Knowledge base must match; past evidence is never reused.</span></span>
                      </label>
                    </fieldset>
                  </CollapsibleContent>
                </Collapsible>
                {jiraProject && (
                  <Collapsible open={jiraOpen} onOpenChange={setJiraOpen}>
                    <CollapsibleContent>
                      <fieldset id="jira-run" disabled={starting} className="space-y-3 border-t px-4 py-4">
                        <legend className="sr-only">Jira</legend>
                        <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
                          <ListChecks className="mt-px size-4 shrink-0 text-primary" />
                          <p>Optionally link this run to your Jira project <strong className="text-foreground">{jiraProject}</strong>. Choose whether to verify issues marked fixed, file new findings, or both. Open issues are never retested: findings that match one are linked instead of filed again. Settings defaults apply only after you enable Jira here.</p>
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor="jira-ticket">Jira MCP ticket (optional)</Label>
                          <Input id="jira-ticket" className="max-w-xs" placeholder={`${jiraProject}-123`} maxLength={67} spellCheck={false} value={jira.issueKey ?? ""} onChange={event => updateJira({ ...jira, issueKey: event.target.value })} />
                          <p className="text-xs text-muted-foreground">Use the ticket’s summary and description as test requirements. They are saved with this run and sent to the model. This alone never writes to Jira. <Link href="/settings?tab=integrations" className="underline">Jira MCP settings</Link></p>
                        </div>
                        <label className="flex items-start gap-2.5 text-sm"><Checkbox className="mt-0.5" checked={jiraEnabled} onCheckedChange={(checked) => { setJiraEnabled(checked === true); if (checked === true) updateJira({ ...jira, autoFile: runtime?.jira.autoFile === true }); }} /><span>Enable Jira retesting or filing for this run</span></label>
                        <label className="flex items-start gap-2.5 text-sm"><Checkbox className="mt-0.5" disabled={!jiraEnabled} checked={jira.retestKnown} onCheckedChange={(checked) => updateJira({ ...jira, retestKnown: checked === true })} /><span>Verify fixed {jiraProject} issues<span className="block text-xs text-muted-foreground">Re-checks up to 15 most recently updated Done issues to confirm each fix holds. Issues closed as won&apos;t do or duplicate are skipped.</span></span></label>
                        <label className="flex items-start gap-2.5 text-sm"><Checkbox className="mt-0.5" disabled={!jiraEnabled} checked={jira.autoFile} onCheckedChange={(checked) => updateJira({ ...jira, autoFile: checked === true })} /><span>File new findings to Jira when the run ends<span className="block text-xs text-muted-foreground">At most 15 per run, each with steps, expected and actual result, severity and screenshot.</span></span></label>
                        <div className="grid gap-1.5 sm:max-w-xs"><Label htmlFor="jira-label">Label <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="jira-label" placeholder="e.g. brightleaf" maxLength={64} spellCheck={false} value={jira.label ?? ""} onChange={(event) => updateJira({ ...jira, label: event.target.value })} /><span className="text-xs text-muted-foreground">Only issues with this label are considered, and new issues get it, so once they are fixed a later run verifies them.</span></div>
                      </fieldset>
                    </CollapsibleContent>
                  </Collapsible>
                )}
                <Collapsible open={accountOpen} onOpenChange={setAccountOpen}>
                  <CollapsibleContent>
                    <fieldset id="test-account" disabled={starting} className="space-y-3 border-t px-4 py-4">
                      <legend className="sr-only">Test account</legend>
                      <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
                        <ShieldCheck className="mt-px size-4 shrink-0 text-emerald-600" />
                        <p>Give the agents an account so they can sign in and test the signed-in app. Use a dedicated test account. The password is encrypted, never shown to the AI model (it types a placeholder that is filled in) and deleted when the run ends. Every agent in the run may use it.</p>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="grid gap-1.5"><Label htmlFor="account-username">Username or email</Label><Input id="account-username" autoComplete="off" spellCheck={false} maxLength={200} value={account.username} onChange={(event) => { setAccount({ ...account, username: event.target.value }); setStartError(null); }} /></div>
                        <div className="grid gap-1.5"><Label htmlFor="account-password">Password</Label><Input id="account-password" type="password" autoComplete="new-password" maxLength={200} value={account.password} onChange={(event) => { setAccount({ ...account, password: event.target.value }); setStartError(null); }} /></div>
                        <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="account-login">Login page <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="account-login" type="url" placeholder="https://app.example.com/login" maxLength={2000} value={account.loginUrl} onChange={(event) => { setAccount({ ...account, loginUrl: event.target.value }); setStartError(null); }} /></div>
                        <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="account-notes">Notes for the agents <span className="font-normal text-muted-foreground">(optional)</span></Label><Textarea id="account-notes" rows={2} className="min-h-[60px]" placeholder="e.g. Sign up with these details if the account doesn't exist. No 2FA." maxLength={1000} value={account.notes} onChange={(event) => setAccount({ ...account, notes: event.target.value })} /></div>
                      </div>
                      {Object.values(account).some((value) => value) && <Button type="button" variant="ghost" size="sm" onClick={() => setAccount(emptyAccount)} className="text-muted-foreground"><X />Clear test account</Button>}
                    </fieldset>
                  </CollapsibleContent>
                </Collapsible>
              </form>
              <p className="text-center text-xs leading-relaxed text-muted-foreground">A real browser session will start. Only test sites you are authorized to access. Fixture contents (DOCX, PDF, TXT, JSON, CSV, MD, HTML) are readable by this run only.</p>
              <div aria-live="polite" className="sr-only">{starting ? "Starting browser test" : ""}</div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
