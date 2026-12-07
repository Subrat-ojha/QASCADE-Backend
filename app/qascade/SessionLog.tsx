"use client";

import clsx from "clsx";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Camera,
  ChevronDown,
  Copy,
  Download,
  Globe,
  ListChecks,
  Loader2,
  Plus,
  Search,
  Square,
  Terminal,
  X,
} from "lucide-react";
import type { CaseCounts, ConsoleLevel, Session, SessionEvent, WorkerSummary } from "@/lib/types";
import { artifactUrl, caseRows, findingHref, formatClock, formatDate, targetLabel, type CaseRow } from "./format";
import { StatusBadge } from "./components/ui/Badge";
import { Button } from "./components/ui/Button";
import { Checkbox, EmptyState, KeyValue } from "./components/ui/Primitives";

type Tab = "activity" | "cases" | "console" | "network" | "controls";
type ActivityKind = "prompt" | "message" | "action" | "finding" | "error";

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
  message: "MESSAGE",
  action: "ACTION",
  finding: "FINDING",
  error: "ERROR",
};

const kindColor: Record<ActivityKind, string> = {
  prompt: "text-ai-700",
  message: "text-ink-400",
  action: "text-brand-700",
  finding: "text-red-700",
  error: "text-red-600",
};

const levelColor: Record<ConsoleLevel, string> = {
  error: "text-red-600",
  warning: "text-amber-700",
  info: "text-brand-700",
  debug: "text-ink-400",
  log: "text-ink-500",
};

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
  const [expanded, setExpanded] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastTab = useRef<Tab>("activity");

  const tests = useMemo(() => caseRows(run), [run]);
  const logsSession = media ?? (run.workers ? null : run);
  const consoleLogs = logsSession?.consoleLogs ?? [];
  const networkLogs = logsSession?.networkLogs ?? [];
  const consoleTotal = logsSession?.consoleTotal ?? consoleLogs.length;
  const networkTotal = logsSession?.networkTotal ?? networkLogs.length;
  const workerName = worker?.name ?? run.workerName ?? "Session";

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
          kind: "action",
          text: event.label,
          worker: name,
          detail: event.detail,
          screenshot: event.screenshot,
          screenshotSession: event.workerId ?? run.id,
        });
      } else if (event.type === "bug") {
        rows.push({
          key: `b${index}`,
          at: event.at,
          kind: "finding",
          text: run.bugs.find((bug) => bug.id === event.bugId)?.title ?? `Reported finding #${event.bugId}`,
          worker: name,
          bugId: event.bugId,
        });
      } else {
        rows.push({ key: `e${index}`, at: event.at, kind: "error", text: event.text, worker: name });
      }
    });
    return rows;
  }, [run]);

  const needle = query.trim().toLowerCase();
  const visibleActivity = useMemo(
    () => needle
      ? activity.filter((row) => `${row.kind} ${row.text} ${row.detail ?? ""} ${row.worker ?? ""}`.toLowerCase().includes(needle))
      : activity,
    [activity, needle],
  );
  const visibleTests = useMemo(
    () => needle
      ? tests.filter((test: CaseRow) => `${test.id} ${test.title} ${test.status} ${test.workerName} ${test.notes ?? ""}`.toLowerCase().includes(needle))
      : tests,
    [tests, needle],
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
    if (tab === "cases" || tab === "controls") {
      if (changed) container.scrollTop = 0;
      return;
    }
    if (changed) container.scrollTop = follow ? container.scrollHeight : 0;
    else if (follow) container.scrollTop = container.scrollHeight;
  }, [follow, tab, activityRows.length, consoleRows.length, networkRows.length, visibleTests.length, needle]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  function selectTab(next: Tab) {
    setTab(next);
    setQuery("");
    setExpanded(null);
    setMenuOpen(false);
    setNotice(null);
  }

  function payload() {
    if (tab === "activity") return { session: run.id, prompt: run.prompt, events: activityRows };
    if (tab === "cases") return { session: run.id, cases: visibleTests };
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
    setMenuOpen(false);
    setNotice("Downloaded visible entries.");
  }

  async function copy() {
    setMenuOpen(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser context.");
      await navigator.clipboard.writeText(JSON.stringify(payload(), null, 2));
      setNotice("Copied visible entries.");
    } catch (cause) {
      setNotice(cause instanceof Error ? `Could not copy. ${cause.message}` : "Could not copy.");
    }
  }

  const tabs: { value: Tab; label: string; count?: number | string }[] = [
    { value: "activity", label: "Activity" },
    { value: "cases", label: "Cases", count: counts?.total },
    { value: "console", label: "Console", count: logsLoading ? "…" : consoleTotal },
    { value: "network", label: "Network", count: logsLoading ? "…" : networkTotal },
    { value: "controls", label: "Controls" },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 overflow-x-auto scroll-thin border-b border-line bg-subtle/50 px-2 py-1.5">
        <div className="flex w-max items-center gap-1" role="tablist" aria-label="Session logs">
          {tabs.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              onClick={() => selectTab(item.value)}
              className={clsx(
                "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium whitespace-nowrap transition-colors",
                tab === item.value
                  ? "border-line bg-surface text-ink-900 shadow-card"
                  : "border-transparent text-ink-500 hover:bg-surface/70 hover:text-ink-900",
              )}
            >
              {item.label}
              {item.count !== undefined && (
                <span className={clsx("rounded px-1 text-[10px] font-semibold tabular-nums", tab === item.value ? "bg-brand-600 text-snow" : "bg-slate-200/70 text-ink-500")}>{item.count}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {(tab === "console" || tab === "network") && (
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5 text-[10px] text-ink-400">
          <span className="truncate">Logs for {workerName}</span>
          <span className="ml-auto shrink-0">{worker ? worker.status : run.status}</span>
        </div>
      )}

      {tab !== "controls" && (
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-400" />
            <input
              aria-label={`Filter ${tab}`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={tab === "cases" ? "Filter cases" : "Filter logs"}
              className="input h-8 pl-8 pr-7 text-xs"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear filter" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-ink-400 hover:text-ink-900">
                <X className="size-3" />
              </button>
            )}
          </div>
          <div className="relative shrink-0">
            <button
              type="button"
              aria-label="Log actions"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              className="inline-flex size-8 items-center justify-center rounded-md border border-line bg-surface text-ink-500 transition-colors hover:text-ink-900"
            >
              <Plus className="size-4" />
            </button>
            {menuOpen && (
              <>
                <button type="button" aria-label="Close menu" className="fixed inset-0 z-20 cursor-default" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 top-9 z-30 w-48 rounded-md border border-line bg-surface p-1 shadow-card">
                  <button type="button" onClick={download} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-ink-700 hover:bg-subtle">
                    <Download className="size-3.5" /> Download {tab} JSON
                  </button>
                  <button type="button" onClick={() => void copy()} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-ink-700 hover:bg-subtle">
                    <Copy className="size-3.5" /> Copy visible rows
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {notice && <div role="status" className="shrink-0 border-b border-line bg-subtle/60 px-3 py-1.5 text-[10px] text-ink-500">{notice}</div>}

      <div ref={scrollRef} role="tabpanel" aria-label={tab} className="min-h-0 flex-1 overflow-auto scroll-thin">
        {tab === "activity" && (
          activityRows.length ? (
            <table className="w-full table-fixed border-collapse text-left">
              <thead>
                <tr className="sticky top-0 z-10 border-b border-line bg-surface text-[10px] uppercase tracking-wide text-ink-400">
                  <th className="w-[84px] px-2 py-1.5 font-medium">Time</th>
                  <th className="w-[54px] px-2 py-1.5 font-medium">Type</th>
                  <th className="px-2 py-1.5 font-medium">Message</th>
                </tr>
              </thead>
              <tbody>
                {activityRows.map((row) => {
                  const open = expanded === row.key;
                  const canExpand = Boolean(row.detail);
                  return (
                    <Fragment key={row.key}>
                      <tr className="border-b border-line/70 align-top hover:bg-subtle/60">
                        <td className="whitespace-nowrap px-2 py-1.5 font-mono text-[10px] tabular-nums text-ink-400">{formatClock(row.at)}</td>
                        <td className="px-2 py-1.5"><span className={clsx("text-[10px] font-semibold tracking-wide", kindColor[row.kind])}>{kindLabel[row.kind]}</span></td>
                        <td className="px-2 py-1.5 text-xs text-ink-800">
                          <div className="flex items-start gap-1.5">
                            <div className="min-w-0 flex-1">
                              {row.bugId !== undefined ? (
                                <Link href={findingHref(run.id, row.bugId)} className="text-brand-700 hover:underline">{row.text}</Link>
                              ) : canExpand ? (
                                <button type="button" onClick={() => setExpanded(open ? null : row.key)} className={clsx("block w-full whitespace-pre-wrap break-words text-left hover:text-ink-900", row.kind === "error" && "text-red-600")}>{row.text}</button>
                              ) : (
                                <span className={clsx("whitespace-pre-wrap break-words", row.kind === "error" && "text-red-600")}>{row.text}</span>
                              )}
                              {row.worker && <div className="mt-0.5 truncate text-[10px] text-ink-400">{row.worker}</div>}
                            </div>
                            {row.screenshot && (
                              <a href={artifactUrl(row.screenshotSession ?? run.id, row.screenshot)} target="_blank" rel="noreferrer" aria-label="Open step screenshot" className="mt-0.5 shrink-0 text-ink-400 hover:text-ink-900">
                                <Camera className="size-3.5" />
                              </a>
                            )}
                            {canExpand && <ChevronDown className={clsx("mt-0.5 size-3.5 shrink-0 text-ink-400 transition-transform", open && "rotate-180")} />}
                          </div>
                        </td>
                      </tr>
                      {open && (
                        <tr className="border-b border-line bg-subtle/60">
                          <td colSpan={3} className="px-3 py-2">
                            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-ink-600">{row.detail}</pre>
                            {row.screenshot && <img src={artifactUrl(row.screenshotSession ?? run.id, row.screenshot)} alt={`Step evidence: ${row.text}`} loading="lazy" className="mt-2 w-full rounded border border-line" />}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          ) : <EmptyState icon={Activity} title="No activity matches this filter" body="Clear the filter to see the session prompt and recorded actions." action={<Button size="xs" onClick={() => setQuery("")}>Clear filter</Button>} />
        )}

        {tab === "cases" && (
          !counts ? (
            <EmptyState icon={ListChecks} title="Legacy case tracking unknown" body="This session predates recorded case outcomes." />
          ) : !tests.length ? (
            <EmptyState icon={ListChecks} title="No cases recorded yet" body="Cases appear when the worker plan is available." />
          ) : !visibleTests.length ? (
            <EmptyState icon={ListChecks} title="No cases match this filter" action={<Button size="xs" onClick={() => setQuery("")}>Clear filter</Button>} />
          ) : (
            <div className="space-y-2 p-3">
              {visibleTests.map((test) => (
                <article key={`${test.workerId}-${test.id}`} className="rounded-lg border border-line bg-surface p-3">
                  <div className="flex items-start gap-2"><span className="flex-1 text-xs font-medium text-ink-900">{test.title}</span><StatusBadge status={test.status} /></div>
                  <p className="mt-1 text-[10px] text-ink-400">{test.workerName} · {test.id}</p>
                  {test.notes && <p className="mt-2 whitespace-pre-wrap text-xs text-ink-600">{test.notes}</p>}
                  {test.status === "failed" && !test.bugIds?.length && <p className="mt-2 text-[10px] text-amber-700">This failed case has no reported finding, so no focused bug video was captured. Re-run the case to record a finding and clip.</p>}
                  {test.bugIds?.map((id) => <Link key={id} href={findingHref(run.id, id)} className="mt-2 mr-3 inline-block text-xs text-brand-700">Reported finding #{id}</Link>)}
                </article>
              ))}
            </div>
          )
        )}

        {tab === "console" && (
          !logsSession ? (
            logsLoading ? <EmptyState icon={Loader2} title="Loading logs" body="Waiting for the selected worker session to load." /> : <EmptyState icon={Terminal} title="Logs pending" body="Console messages appear after this worker starts its browser." />
          ) : !consoleLogs.length ? (
            <EmptyState icon={Terminal} title="No console messages" body="No console messages were recorded for this session." />
          ) : !consoleRows.length ? (
            <EmptyState icon={Terminal} title="No console entries match this filter" action={<Button size="xs" onClick={() => setQuery("")}>Clear filter</Button>} />
          ) : (
            <table className="w-full table-fixed border-collapse text-left">
              <thead>
                <tr className="sticky top-0 z-10 border-b border-line bg-surface text-[10px] uppercase tracking-wide text-ink-400">
                  <th className="w-[84px] px-2 py-1.5 font-medium">Time</th>
                  <th className="w-[58px] px-2 py-1.5 font-medium">Level</th>
                  <th className="px-2 py-1.5 font-medium">Message</th>
                </tr>
              </thead>
              <tbody>
                {consoleRows.map((entry, index) => (
                  <tr key={`${entry.at}-${index}`} className="border-b border-line/70 align-top hover:bg-subtle/60">
                    <td className="whitespace-nowrap px-2 py-1.5 font-mono text-[10px] tabular-nums text-ink-400">{formatClock(entry.at)}</td>
                    <td className="px-2 py-1.5"><span className={clsx("text-[10px] font-semibold uppercase", levelColor[entry.level])}>{entry.level}</span></td>
                    <td className="px-2 py-1.5 text-xs text-ink-800">
                      <div className="break-words">{entry.text}</div>
                      {entry.url && <div className="mt-0.5 truncate text-[10px] text-ink-400" title={entry.url}>{entry.url}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === "network" && (
          !logsSession ? (
            logsLoading ? <EmptyState icon={Loader2} title="Loading logs" body="Waiting for the selected worker session to load." /> : <EmptyState icon={Globe} title="Logs pending" body="Network responses appear after this worker starts its browser." />
          ) : !networkLogs.length ? (
            <EmptyState icon={Globe} title="No network responses" body="No network responses were recorded for this session." />
          ) : !networkRows.length ? (
            <EmptyState icon={Globe} title="No network entries match this filter" action={<Button size="xs" onClick={() => setQuery("")}>Clear filter</Button>} />
          ) : (
            <table className="w-full table-fixed border-collapse text-left">
              <thead>
                <tr className="sticky top-0 z-10 border-b border-line bg-surface text-[10px] uppercase tracking-wide text-ink-400">
                  <th className="w-[84px] px-2 py-1.5 font-medium">Time</th>
                  <th className="w-[46px] px-2 py-1.5 font-medium">Method</th>
                  <th className="w-[42px] px-2 py-1.5 font-medium">Status</th>
                  <th className="px-2 py-1.5 font-medium">URL</th>
                </tr>
              </thead>
              <tbody>
                {networkRows.map((entry, index) => (
                  <tr key={`${entry.at}-${index}`} className="border-b border-line/70 align-top hover:bg-subtle/60">
                    <td className="whitespace-nowrap px-2 py-1.5 font-mono text-[10px] tabular-nums text-ink-400">{formatClock(entry.at)}</td>
                    <td className="px-2 py-1.5 text-[10px] font-semibold text-ink-500">{entry.method}</td>
                    <td className={clsx("px-2 py-1.5 text-[10px] font-semibold tabular-nums", entry.status === 0 || entry.status >= 500 ? "text-red-600" : entry.status >= 400 ? "text-amber-700" : entry.status >= 300 ? "text-brand-700" : "text-emerald-700")}>{entry.status === 0 ? "ERR" : entry.status}</td>
                    <td className="px-2 py-1.5 text-[11px] text-ink-700">
                      <div className="break-all" title={`${entry.resourceType ?? ""} ${entry.url}`}>{entry.url}</div>
                      {entry.error && <div className="mt-0.5 text-[10px] text-red-600">{entry.error}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === "controls" && (
          <div className="space-y-5 p-4">
            <section>
              <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Run</h3>
              <dl className="grid grid-cols-2 gap-3">
                <KeyValue label="Status"><StatusBadge status={run.status} /></KeyValue>
                <KeyValue label="Started">{formatDate(run.createdAt)}</KeyValue>
                <div className="col-span-2"><KeyValue label="Target">{targetLabel(run.prompt)}</KeyValue></div>
                <div className="col-span-2"><KeyValue label="Request"><span className="whitespace-pre-wrap text-xs">{run.prompt}</span></KeyValue></div>
              </dl>
            </section>

            {worker && (
              <section>
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Selected worker</h3>
                <div className="rounded-md border border-line bg-surface p-3">
                  <div className="flex items-center gap-2"><span className="text-xs font-medium text-ink-900">{worker.name}</span><StatusBadge status={worker.status} /><span className="ml-auto text-[10px] text-ink-400">{worker.testCases.length} cases · {worker.bugs} findings</span></div>
                  {worker.scope && <p className="mt-2 whitespace-pre-wrap text-xs text-ink-500">{worker.scope}</p>}
                  {worker.summary && <p className="mt-2 whitespace-pre-wrap text-xs text-ink-500">{worker.summary}</p>}
                </div>
              </section>
            )}

            <section>
              <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Playback</h3>
              <Checkbox checked={follow} onChange={setFollow} label="Follow new activity" description="Keep Activity, Console and Network scrolled to the newest entry." />
              <p className="mt-2 text-[10px] leading-relaxed text-ink-400">Console and Network follow the worker selected above the browser preview: {workerName}. {consoleTotal} console entries and {networkTotal} network responses captured; the latest {DISPLAY_LIMIT} are shown.</p>
            </section>

            <section>
              <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Actions</h3>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="danger" size="sm" icon={Square} disabled={run.status !== "running"} onClick={onStopRequest}>Stop run</Button>
                {run.status !== "running" && <Button size="sm" icon={Download} onClick={() => window.open(artifactUrl(worker?.id ?? run.id, "report.md"), "_blank", "noopener")}>Open report</Button>}
              </div>
              <div className="mt-3 space-y-1 text-xs">
                {(logsSession?.videos ?? run.videos).map((video) => (
                  <a key={video} href={artifactUrl(logsSession?.id ?? run.id, video)} target="_blank" rel="noreferrer" className="block truncate text-brand-700 hover:underline">{video}</a>
                ))}
                {!(logsSession?.videos ?? run.videos).length && <p className="text-[10px] text-ink-400">{run.status === "running" ? "Recordings finalize when the worker closes." : "No finalized recordings are available."}</p>}
              </div>
            </section>

            {(run.summary || worker?.summary) && (
              <section>
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Summary</h3>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-ink-600">{worker?.summary ?? run.summary}</p>
              </section>
            )}

            {counts && (
              <section>
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Coverage</h3>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {(["passed", "failed", "blocked", "pending", "running", "not_applicable"] as const).map((key) => (
                    <div key={key} className="rounded border border-line bg-surface px-2 py-1.5"><div className="text-[10px] capitalize text-ink-400">{key.replace("_", " ")}</div><div className="mt-0.5 font-semibold tabular-nums text-ink-900">{counts[key]}</div></div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {(tab === "console" || tab === "network") && activeTruncated && (
          <p className="border-t border-line px-3 py-2 text-[10px] text-ink-400">Showing the latest {DISPLAY_LIMIT} of {totalForNotice} matching entries. Download the visible rows above.</p>
        )}
      </div>
    </div>
  );
}
