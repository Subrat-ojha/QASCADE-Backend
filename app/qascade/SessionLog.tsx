"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Camera,
  ChevronDown,
  Copy,
  Download,
  Globe,
  ListChecks,
  Loader2,
  Mail,
  MoreHorizontal,
  Search,
  Square,
  Terminal,
  X,
} from "lucide-react";
import type { CaseCounts, ConsoleLevel, Session, SessionEvent, WorkerSummary } from "@/lib/types";
import { artifactUrl, caseRows, findingHref, findingKey, formatClock, formatDate, targetLabel, type CaseRow } from "./format";
import { cn } from "cn";
import { toast } from "sonner";
import { StatusBadge } from "./components/ui/Badge";
import { Checkbox, EmptyState, KeyValue } from "./components/ui/Primitives";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Tab = "activity" | "cases" | "inbox" | "console" | "network" | "controls";
type ActivityKind = "prompt" | "guidance" | "message" | "action" | "finding" | "error" | "trace";

type ActivityRow = {
  key: string;
  at: number;
  kind: ActivityKind;
  text: string;
  worker?: string;
  detail?: string;
  screenshot?: string;
  screenshotSession?: string;
  bugId?: number;
};

const kindLabel: Record<ActivityKind, string> = {
  prompt: "PROMPT",
  guidance: "YOU",
  message: "MESSAGE",
  action: "ACTION",
  finding: "FINDING",
  error: "ERROR",
  trace: "STAGE",
};

const kindColor: Record<ActivityKind, string> = {
  prompt: "bg-ai/10 text-ai",
  guidance: "bg-ai/15 text-ai",
  message: "bg-muted text-muted-foreground",
  action: "bg-primary/10 text-primary",
  finding: "bg-destructive/10 text-destructive",
  error: "bg-destructive/10 text-destructive",
  trace: "bg-primary/10 text-primary",
};

const levelColor: Record<ConsoleLevel, string> = {
  error: "text-red-600 dark:text-red-400",
  warning: "text-amber-700 dark:text-amber-400",
  info: "text-blue-700 dark:text-blue-400",
  debug: "text-muted-foreground",
  log: "text-muted-foreground",
};

const sectionTitle = "mb-2 text-xs font-medium text-muted-foreground";

const DISPLAY_LIMIT = 1000;

export default function SessionLog({
  run,
  worker,
  media,
  logsLoading = false,
  counts,
  onStopRequest,
}: {
  run: Session;
  worker?: WorkerSummary;
  media: Session | null;
  logsLoading?: boolean;
  counts?: CaseCounts;
  onStopRequest: () => void;
}) {
  const [tab, setTab] = useState<Tab>("activity");
  const [query, setQuery] = useState("");
  const [follow, setFollow] = useState(true);
  const [stagesOnly, setStagesOnly] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastTab = useRef<Tab>("activity");

  const tests = useMemo(() => caseRows(run), [run]);
  const logsSession = media ?? (run.workers ? null : run);
  const consoleLogs = logsSession?.consoleLogs ?? [];
  const networkLogs = logsSession?.networkLogs ?? [];
  const consoleTotal = logsSession?.consoleTotal ?? consoleLogs.length;
  const networkTotal = logsSession?.networkTotal ?? networkLogs.length;
  const workerName = worker?.name ?? run.workerName ?? "Session";
  const inbox = logsSession?.inbox;
  const inboxMessages = inbox?.messages ?? [];

  const activity = useMemo<ActivityRow[]>(() => {
    const rows: ActivityRow[] = [{ key: "prompt", at: run.createdAt, kind: "prompt", text: run.prompt }];
    run.events.forEach((event: SessionEvent, index) => {
      const name = event.workerName ?? run.workers?.find((item) => item.id === event.workerId)?.name;
      if (event.type === "message") {
        rows.push({ key: `m${index}`, at: event.at, kind: "message", text: event.text, worker: name });
      } else if (event.type === "step") {
        rows.push({
          key: `s${index}`,
          at: event.at,
          kind: event.ok ? "action" : "error",
          text: event.label,
          worker: name,
          detail: event.detail,
          screenshot: event.screenshot,
          screenshotSession: event.workerId ?? run.id,
        });
      } else if (event.type === "guidance") {
        // One row per worker that received the message; the worker name says who has it.
        rows.push({ key: `g${index}`, at: event.at, kind: "guidance", text: event.text, worker: name ? `Received by ${name}` : undefined });
      } else if (event.type === "bug") {
        rows.push({
          key: `b${index}`,
          at: event.at,
          kind: "finding",
          text: run.bugs.find((bug) => bug.id === event.bugId)?.title ?? `Reported finding ${findingKey(run.id, event.bugId)}`,
          worker: name,
          bugId: event.bugId,
        });
      } else if (event.type === "trace") {
        rows.push({
          key: `t${index}`,
          at: event.at,
          kind: "trace",
          text: `${event.text} · ${event.status}`,
          worker: name ? `${name} · ${event.phase}` : event.phase,
          detail: [
            event.detail,
            event.durationMs !== undefined ? `Duration: ${event.durationMs} ms` : "",
            event.usage ? `Tokens: ${event.usage.input} in / ${event.usage.output} out` : "",
          ].filter(Boolean).join("\n"),
        });
      } else {
        rows.push({ key: `e${index}`, at: event.at, kind: "error", text: event.text, worker: name });
      }
    });
    return rows;
  }, [run]);

  const needle = query.trim().toLowerCase();
  const visibleActivity = useMemo(
    () => needle || stagesOnly
      ? activity.filter(row => (!stagesOnly || row.kind === "trace" || row.kind === "error") &&
          (!needle || `${kindLabel[row.kind]} ${row.text} ${row.detail ?? ""} ${row.worker ?? ""}`.toLowerCase().includes(needle)))
      : activity,
    [activity, needle, stagesOnly],
  );
  const visibleTests = useMemo(
    () => needle
      ? tests.filter((test: CaseRow) => `${test.id} ${test.title} ${test.status} ${test.workerName} ${test.notes ?? ""}`.toLowerCase().includes(needle))
      : tests,
    [tests, needle],
  );
  const visibleInbox = useMemo(
    () => needle
      ? inboxMessages.filter((message) => `${message.from} ${message.subject} ${message.text}`.toLowerCase().includes(needle))
      : inboxMessages,
    [inboxMessages, needle],
  );
  const visibleConsole = useMemo(
    () => needle
      ? consoleLogs.filter((entry) => `${entry.level} ${entry.text} ${entry.url ?? ""}`.toLowerCase().includes(needle))
      : consoleLogs,
    [consoleLogs, needle],
  );
  const visibleNetwork = useMemo(
    () => needle
      ? networkLogs.filter((entry) => `${entry.method} ${entry.status} ${entry.url} ${entry.resourceType ?? ""} ${entry.error ?? ""}`.toLowerCase().includes(needle))
      : networkLogs,
    [networkLogs, needle],
  );

  const activityRows = visibleActivity;
  const consoleRows = visibleConsole.slice(-DISPLAY_LIMIT);
  const networkRows = visibleNetwork.slice(-DISPLAY_LIMIT);
  const activeTruncated = tab === "console" ? visibleConsole.length > consoleRows.length : tab === "network" ? visibleNetwork.length > networkRows.length : false;
  const totalForNotice = tab === "console" ? visibleConsole.length : visibleNetwork.length;

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const changed = lastTab.current !== tab;
    lastTab.current = tab;
    if (tab === "cases" || tab === "controls" || tab === "inbox") {
      if (changed) container.scrollTop = 0;
      return;
    }
    if (changed) container.scrollTop = follow ? container.scrollHeight : 0;
    else if (follow && !expanded) container.scrollTop = container.scrollHeight;
  }, [follow, tab, activityRows.length, consoleRows.length, networkRows.length, visibleTests.length, needle, expanded]);

  function selectTab(next: Tab) {
    setTab(next);
    setQuery("");
    setExpanded(null);
  }

  function payload() {
    if (tab === "activity") return { session: run.id, prompt: run.prompt, events: activityRows };
    if (tab === "cases") return { session: run.id, cases: visibleTests };
    if (tab === "inbox") return { session: logsSession?.id ?? run.id, address: inbox?.address ?? null, messages: visibleInbox };
    if (tab === "console") return { session: logsSession?.id ?? run.id, console: consoleRows };
    if (tab === "network") return { session: logsSession?.id ?? run.id, network: networkRows };
    return {
      run: { id: run.id, prompt: run.prompt, status: run.status, createdAt: run.createdAt, summary: run.summary },
      worker: worker ?? null,
      session: logsSession?.id ?? null,
      consoleTotal,
      networkTotal,
    };
  }

  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload(), null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `qa-${logsSession?.id ?? run.id}-${tab}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded the visible entries");
  }

  async function copy(text = JSON.stringify(payload(), null, 2), label = "Copied the visible entries") {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser context.");
      await navigator.clipboard.writeText(text);
      toast.success(label);
    } catch (cause) {
      toast.error("Could not copy", { description: cause instanceof Error ? cause.message : undefined });
    }
  }

  const clearFilter = <Button variant="outline" size="sm" onClick={() => { setQuery(""); setStagesOnly(false); }}>Clear filter</Button>;
  const th = "sticky top-0 z-10 bg-background px-2 py-2 text-left text-xs font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]";
  const pending = (icon: typeof Terminal, what: string) => logsLoading
    ? <EmptyState icon={Loader2} title={`Loading ${what}`} body="Waiting for the selected agent's session to load." />
    : <EmptyState icon={icon} title={`${what[0]!.toUpperCase()}${what.slice(1)} pending`} body={what === "inbox" ? "Each agent gets its own disposable inbox once its browser starts and it needs one." : `${what === "console logs" ? "Console messages" : "Network responses"} appear after this agent starts its browser.`} />;

  const tabs: { value: Tab; label: string; count?: number | string }[] = [
    { value: "activity", label: "Activity" },
    { value: "cases", label: "Cases", count: counts?.total },
    { value: "inbox", label: "Inbox", count: logsLoading ? "…" : inbox ? inboxMessages.length : undefined },
    { value: "console", label: "Console", count: logsLoading ? "…" : consoleTotal },
    { value: "network", label: "Network", count: logsLoading ? "…" : networkTotal },
    { value: "controls", label: "Controls" },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 overflow-x-auto border-b px-2 py-2">
        <Tabs value={tab} onValueChange={(value) => selectTab(value as Tab)}>
          <TabsList aria-label="Session logs" className="h-8">
            {tabs.map((item) => (
              <TabsTrigger key={item.value} value={item.value} className="h-6 gap-1.5 px-2 text-xs">
                {item.label}
                {item.count !== undefined && <span className={cn("rounded-full px-1.5 text-[10px] font-semibold tabular-nums", tab === item.value ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground")}>{item.count}</span>}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {tab !== "controls" && (
        <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label={`Filter ${tab}`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tab === "cases" ? "Filter cases" : tab === "inbox" ? "Filter emails" : tab === "activity" ? "Filter activity" : "Filter logs"} className="h-8 pr-8 pl-8 text-xs" />
            {query && <Button variant="ghost" size="icon-xs" onClick={() => setQuery("")} aria-label="Clear filter" className="absolute top-1/2 right-1 -translate-y-1/2"><X /></Button>}
          </div>
          {(tab === "console" || tab === "network" || tab === "inbox") && <span className="hidden max-w-[120px] shrink-0 truncate text-xs text-muted-foreground sm:inline" title={`${workerName} · ${worker ? worker.status : run.status}`}>{workerName}</span>}
          {tab === "activity" && <Button variant={stagesOnly ? "secondary" : "outline"} size="sm" aria-pressed={stagesOnly} onClick={() => { setStagesOnly(!stagesOnly); setExpanded(null); }}>Stages</Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon-sm" aria-label="Log actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={download}><Download />Download {tab} as JSON</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void copy()}><Copy />Copy visible rows</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <div ref={scrollRef} role="tabpanel" aria-label={tab} className="min-h-0 flex-1 overflow-auto">
        {tab === "activity" && (
          activityRows.length ? (
            <ol className="divide-y">
              {activityRows.map((row) => {
                const open = expanded === row.key;
                const canExpand = Boolean(row.detail);
                return (
                  <li key={row.key} className={cn("px-3 py-2 transition-colors hover:bg-muted/40", row.kind === "guidance" && "bg-ai/5")}>
                    <div className="flex items-start gap-2.5">
                      <span className="w-[62px] shrink-0 pt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">{formatClock(row.at)}</span>
                      <span className={cn("mt-px w-[62px] shrink-0 rounded px-1.5 py-0.5 text-center text-[10px] font-semibold tracking-wide", kindColor[row.kind])}>{kindLabel[row.kind]}</span>
                      <div className="min-w-0 flex-1 text-[13px] leading-snug">
                        {row.bugId !== undefined ? (
                          <Link href={findingHref(run.id, row.bugId)} className="font-medium text-destructive hover:underline">{row.text}</Link>
                        ) : canExpand ? (
                          <button type="button" aria-expanded={open} onClick={() => setExpanded(open ? null : row.key)} className={cn("block w-full text-left break-words whitespace-pre-wrap hover:text-foreground", row.kind === "error" && "text-destructive")}>{row.text}</button>
                        ) : (
                          <span className={cn("break-words whitespace-pre-wrap", row.kind === "error" && "text-destructive", row.kind === "message" && "text-muted-foreground")}>{row.text}</span>
                        )}
                        {row.worker && <div className="mt-0.5 truncate text-xs text-muted-foreground">{row.worker}</div>}
                      </div>
                      {row.screenshot && (
                        <Button variant="ghost" size="icon-xs" asChild className="shrink-0 text-muted-foreground"><a href={artifactUrl(row.screenshotSession ?? run.id, row.screenshot)} target="_blank" rel="noreferrer" aria-label="Open step screenshot"><Camera /></a></Button>
                      )}
                      {canExpand && <Button variant="ghost" size="icon-xs" aria-label={`Details: ${row.text}`} aria-expanded={open} onClick={() => setExpanded(open ? null : row.key)}><ChevronDown className={cn("transition-transform", open && "rotate-180")} /></Button>}
                    </div>
                    {open && (
                      <div className="mt-2 rounded-md border bg-muted/40 p-2.5">
                        <pre className="max-h-72 overflow-auto font-sans text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">{row.detail}</pre>
                        {row.screenshot && <img src={artifactUrl(row.screenshotSession ?? run.id, row.screenshot)} alt={`Step evidence: ${row.text}`} loading="lazy" className="mt-2 w-full rounded-md border" />}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          ) : <EmptyState icon={Activity} title="No activity matches this filter" body="Clear the filter to see the run brief and recorded actions." action={clearFilter} />
        )}

        {tab === "cases" && (
          !counts ? (
            <EmptyState icon={ListChecks} title="Legacy case tracking unknown" body="This session predates recorded case outcomes." />
          ) : !tests.length ? (
            <EmptyState icon={ListChecks} title="No cases recorded yet" body="Cases appear when the agent plan is available." />
          ) : !visibleTests.length ? (
            <EmptyState icon={ListChecks} title="No cases match this filter" action={clearFilter} />
          ) : (
            <div className="space-y-2 p-3">
              {visibleTests.map((test) => (
                <article key={`${test.workerId}-${test.id}`} className="rounded-lg border bg-card p-3 shadow-xs">
                  <div className="flex items-start gap-2"><span className="flex-1 text-sm font-medium">{test.title}</span><StatusBadge status={test.status} /></div>
                  <p className="mt-1 text-xs text-muted-foreground">{test.workerName} · <span className="font-mono">{test.id}</span></p>
                  {test.qa && <div className="mt-2 space-y-1 border-l-2 border-primary/40 pl-2 text-xs">
                    <p>Planned technique: {test.qa.technique} · Impact {test.qa.impact} × likelihood {test.qa.likelihood}</p>
                    <p>Risk: {test.qa.risk}</p>
                    <p>Expected: {test.qa.oracle}</p>
                    {!!test.qa.requirementIds.length && <p>Requirements: {test.qa.requirementIds.join(", ")}</p>}
                  </div>}
                  {test.notes && <p className="mt-2 text-xs whitespace-pre-wrap text-muted-foreground">{test.notes}</p>}
                  {test.status === "failed" && !test.bugIds?.length && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">This failed case has no reported finding, so no focused bug video was captured. Re-run the case to record a finding and clip.</p>}
                  {!!test.bugIds?.length && <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">{test.bugIds.map((id) => <Link key={id} href={findingHref(run.id, id)} className="text-xs font-medium text-primary hover:underline">{findingKey(run.id, id)}</Link>)}</div>}
                </article>
              ))}
            </div>
          )
        )}

        {tab === "inbox" && (
          !logsSession ? pending(Mail, "inbox")
          : !inbox ? (
            <EmptyState icon={Mail} title="No inbox for this agent" body={worker && worker.status !== "running" ? "This agent did not create a disposable inbox." : "The agent creates a disposable inbox when a flow needs email, such as sign-up or password reset."} />
          ) : (
            <div className="space-y-2 p-3">
              <div className="rounded-lg border bg-muted/40 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <Mail className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs" title={inbox.address}>{inbox.address}</span>
                  <Button variant="ghost" size="icon-xs" aria-label="Copy inbox address" onClick={() => void copy(inbox.address, "Copied the inbox address")}><Copy /></Button>
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">{inbox.checkedAt ? `Checked ${formatClock(inbox.checkedAt)}. ` : ""}{run.status === "running" && worker?.status === "running" ? "Refreshes about every 15 seconds while this agent runs." : "Final contents when the agent ended."} Email comes from the site under test; links are shown as text and never opened.</p>
              </div>
              {!inboxMessages.length ? (
                <EmptyState icon={Mail} title="No emails yet" body="Messages appear here as soon as the agent's inbox receives them." />
              ) : !visibleInbox.length ? (
                <EmptyState icon={Mail} title="No emails match this filter" action={clearFilter} />
              ) : visibleInbox.map((message) => {
                const open = expanded === `mail-${message.id}`;
                return (
                  <article key={message.id} className="overflow-hidden rounded-lg border bg-card shadow-xs">
                    <button type="button" aria-expanded={open} onClick={() => setExpanded(open ? null : `mail-${message.id}`)} className="flex w-full items-start gap-2 px-3 py-2.5 text-left transition-colors hover:bg-muted/40">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{message.subject || "(no subject)"}</span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{message.from} · {formatClock(message.receivedAt)}</span>
                      </span>
                      <ChevronDown className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
                    </button>
                    {/* Plain text only: email content is attacker-influenced, so it is never rendered as HTML and links stay inert. */}
                    {open && <pre className="max-h-80 overflow-auto border-t bg-muted/20 px-3 py-2.5 font-sans text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">{message.text || "(empty message)"}</pre>}
                  </article>
                );
              })}
            </div>
          )
        )}

        {tab === "console" && (
          !logsSession ? pending(Terminal, "console logs")
          : !consoleLogs.length ? <EmptyState icon={Terminal} title="No console messages" body="No console messages were recorded for this session." />
          : !consoleRows.length ? <EmptyState icon={Terminal} title="No console entries match this filter" action={clearFilter} />
          : (
            <table className="w-full table-fixed border-collapse text-left">
              <thead><tr><th className={cn(th, "w-[78px]")}>Time</th><th className={cn(th, "w-[64px]")}>Level</th><th className={th}>Message</th></tr></thead>
              <tbody className="divide-y">
                {consoleRows.map((entry, index) => (
                  <tr key={`${entry.at}-${index}`} className={cn("align-top transition-colors hover:bg-muted/40", entry.level === "error" && "bg-red-500/5", entry.level === "warning" && "bg-amber-500/5")}>
                    <td className="px-2 py-1.5 font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">{formatClock(entry.at)}</td>
                    <td className="px-2 py-1.5"><span className={cn("text-[11px] font-semibold uppercase", levelColor[entry.level])}>{entry.level}</span></td>
                    <td className="px-2 py-1.5 font-mono text-xs">
                      <div className="break-words">{entry.text}</div>
                      {entry.url && <div className="mt-0.5 truncate text-[11px] text-muted-foreground" title={entry.url}>{entry.url}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === "network" && (
          !logsSession ? pending(Globe, "network logs")
          : !networkLogs.length ? <EmptyState icon={Globe} title="No network responses" body="No network responses were recorded for this session." />
          : !networkRows.length ? <EmptyState icon={Globe} title="No network entries match this filter" action={clearFilter} />
          : (
            <table className="w-full table-fixed border-collapse text-left">
              <thead><tr><th className={cn(th, "w-[78px]")}>Time</th><th className={cn(th, "w-[54px]")}>Method</th><th className={cn(th, "w-[50px]")}>Status</th><th className={th}>URL</th></tr></thead>
              <tbody className="divide-y">
                {networkRows.map((entry, index) => (
                  <tr key={`${entry.at}-${index}`} className="align-top transition-colors hover:bg-muted/40">
                    <td className="px-2 py-1.5 font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">{formatClock(entry.at)}</td>
                    <td className="px-2 py-1.5 font-mono text-[11px] font-semibold text-muted-foreground">{entry.method}</td>
                    <td className="px-2 py-1.5"><span className={cn("rounded px-1 font-mono text-[11px] font-semibold tabular-nums", entry.status === 0 || entry.status >= 500 ? "bg-red-500/10 text-red-700 dark:text-red-400" : entry.status >= 400 ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : entry.status >= 300 ? "bg-blue-500/10 text-blue-700 dark:text-blue-400" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400")}>{entry.status === 0 ? "ERR" : entry.status}</span></td>
                    <td className="px-2 py-1.5 font-mono text-[11px]">
                      <div className="break-all" title={`${entry.resourceType ?? ""} ${entry.url}`}>{entry.url}</div>
                      {entry.error && <div className="mt-0.5 text-destructive">{entry.error}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === "controls" && (
          <div className="space-y-6 p-4">
            <section>
              <h3 className={sectionTitle}>Run</h3>
              <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-3">
                <KeyValue label="Status"><StatusBadge status={run.status} /></KeyValue>
                <KeyValue label="Started">{formatDate(run.createdAt)}</KeyValue>
                <div className="col-span-2"><KeyValue label="Target">{targetLabel(run.prompt)}</KeyValue></div>
                <div className="col-span-2"><KeyValue label="Request"><span className="text-xs whitespace-pre-wrap">{run.prompt}</span></KeyValue></div>
              </dl>
            </section>

            {worker && (
              <section>
                <h3 className={sectionTitle}>Selected agent</h3>
                <div className="rounded-lg border bg-card p-3">
                  <div className="flex items-center gap-2"><span className="text-sm font-medium">{worker.name}</span><StatusBadge status={worker.status} /><span className="ml-auto text-xs text-muted-foreground">{worker.testCases.length} cases · {worker.bugs} findings</span></div>
                  {worker.scope && <p className="mt-2 text-xs whitespace-pre-wrap text-muted-foreground">{worker.scope}</p>}
                  {worker.summary && <p className="mt-2 text-xs whitespace-pre-wrap text-muted-foreground">{worker.summary}</p>}
                </div>
              </section>
            )}

            <section>
              <h3 className={sectionTitle}>Playback</h3>
              <Checkbox checked={follow} onChange={setFollow} label="Follow new activity" description="Keep Activity, Console and Network scrolled to the newest entry." />
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Console and Network follow the agent selected above the browser preview: {workerName}. {consoleTotal} console entries and {networkTotal} network responses captured; the latest {DISPLAY_LIMIT} are shown.</p>
            </section>

            <section>
              <h3 className={sectionTitle}>Actions</h3>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" className="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={run.status !== "running"} onClick={onStopRequest}><Square />Stop run</Button>
                {run.status !== "running" && (!worker || worker.hasSession) && <Button variant="outline" size="sm" asChild><a href={artifactUrl(worker?.id ?? run.id, "report.md")} target="_blank" rel="noopener noreferrer"><Download />Open report</a></Button>}
              </div>
              <div className="mt-3 space-y-1 text-xs">
                {logsSession?.videos.map((video) => (
                  <a key={video} href={artifactUrl(logsSession?.id ?? run.id, video)} target="_blank" rel="noreferrer" className="block truncate font-mono text-primary hover:underline">{video}</a>
                ))}
                {!logsSession?.videos.length && <p className="text-muted-foreground">{run.status === "running" ? "Recordings finalize when the agent closes." : "No finalized agent recordings are available."}</p>}
              </div>
            </section>

            {(run.summary || worker?.summary) && (
              <section>
                <h3 className={sectionTitle}>Summary</h3>
                <p className="text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">{worker?.summary ?? run.summary}</p>
              </section>
            )}

            {counts && (
              <section>
                <h3 className={sectionTitle}>Coverage</h3>
                <div className="grid grid-cols-3 gap-2">
                  {(["passed", "failed", "blocked", "pending", "running", "not_applicable"] as const).map((key) => (
                    <div key={key} className="rounded-lg border bg-card px-2.5 py-2"><div className="text-xs text-muted-foreground capitalize">{key.replace("_", " ")}</div><div className="mt-0.5 text-lg font-semibold tabular-nums">{counts[key]}</div></div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {(tab === "console" || tab === "network") && activeTruncated && (
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">Showing the latest {DISPLAY_LIMIT} of {totalForNotice} matching entries. Download the visible rows above.</p>
        )}
      </div>
    </div>
  );
}
