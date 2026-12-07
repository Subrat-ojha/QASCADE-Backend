"use client";

import clsx from "clsx";
import { Bug as BugIcon, Plus, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { Severity } from "@/lib/types";
import { useFindings } from "./data";
import { findingHref, formatDate, runTitle, targetLabel } from "./format";
import { Badge, ReplayBadge, SeverityBadge, StatusBadge } from "./components/ui/Badge";
import { Button } from "./components/ui/Button";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { Card, EmptyState, PageHeader, Segmented, Select } from "./components/ui/Primitives";

const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];

export default function Bugs() {
  const { findings, loading, error, refresh } = useFindings();
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"priority" | "newest">("priority");
  const severity = params.get("severity") ?? "all";
  const run = params.get("session") ?? "all";
  const target = params.get("target") ?? "all";
  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value === "all") next.delete(key); else next.set(key, value);
    router.replace(`/bugs${next.size ? `?${next}` : ""}`, { scroll: false });
  }
  const runs = useMemo(() => Array.from(new Map(findings.map((finding) => [finding.runId, finding])).values()), [findings]);
  const targets = useMemo(() => Array.from(new Set(findings.map((finding) => targetLabel(finding.runPrompt)))), [findings]);
  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    return findings.filter((finding) =>
      (severity === "all" || finding.severity === severity) &&
      (run === "all" || finding.runId === run) &&
      (target === "all" || targetLabel(finding.runPrompt) === target) &&
      (!query || `${finding.id} ${finding.title} ${finding.description} ${finding.url} ${finding.runId} ${finding.sourceWorker ?? ""} ${finding.sourceSessionId ?? ""}`.toLowerCase().includes(query)),
    ).sort((a, b) => {
      const time = (b.reportedAt ?? b.runCreatedAt) - (a.reportedAt ?? a.runCreatedAt);
      return sort === "newest" ? time : SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || time;
    });
  }, [findings, q, severity, run, target, sort]);
  const anyFilter = severity !== "all" || run !== "all" || target !== "all" || q;

  return (
    <>
      <PageHeader
        eyebrow={<Badge tone="blue">QASCADE · Workspace findings</Badge>}
        title="Agent-reported findings"
        description="Reports from your recorded runs. Exact duplicates are consolidated within a parent run; overlapping reports may remain. These findings have not been independently verified."
        actions={<Button variant="ai" icon={Plus} onClick={() => router.push("/exploration")}>Start a new run</Button>}
      />
      {error && <div className="mt-4"><ErrorState message={error} onRetry={() => void refresh()} /></div>}
      {loading && !findings.length ? <LoadingState label="Loading agent-reported findings…" /> : !error || findings.length ? <>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
          {SEVERITIES.map((value) => (
            <button key={value} type="button" aria-pressed={severity === value} onClick={() => setFilter("severity", severity === value ? "all" : value)} className={clsx("card px-4 py-3 text-left transition-colors", severity === value ? "border-brand-500 ring-2 ring-brand-100" : "hover:border-slate-300")}>
              <div className="flex items-center justify-between"><SeverityBadge severity={value} /><span className="text-[20px] font-semibold tabular-nums">{findings.filter((finding) => finding.severity === value).length}</span></div>
              <div className="text-2xs text-ink-400 mt-1">agent-reported</div>
            </button>
          ))}
        </div>
        <Card className="mt-4 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-line">
            <div className="relative w-64"><Search className="size-3.5 text-ink-400 absolute left-2.5 top-1/2 -translate-y-1/2" /><input aria-label="Search findings" className="input pl-8 h-8" placeholder="Search ID, title, URL or worker" value={q} onChange={(event) => setQ(event.target.value)} /></div>
            <Select aria-label="Severity" className="w-36" value={severity} onChange={(event) => setFilter("severity", event.target.value)}><option value="all">All severities</option>{SEVERITIES.map((value) => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</Select>
            <Select aria-label="Run" className="w-56" value={run} onChange={(event) => setFilter("session", event.target.value)}><option value="all">All runs</option>{runs.map((finding) => <option key={finding.runId} value={finding.runId}>{runTitle(finding.runPrompt)} · {formatDate(finding.runCreatedAt)} · {finding.runId}</option>)}</Select>
            <Select aria-label="Target" className="w-44" value={target} onChange={(event) => setFilter("target", event.target.value)}><option value="all">All targets</option>{targets.map((label) => <option key={label} value={label}>{label}</option>)}</Select>
            {anyFilter && <Button size="xs" variant="ghost" icon={X} onClick={() => { setQ(""); router.replace("/bugs", { scroll: false }); }}>Clear</Button>}
            <span className="ml-auto text-xs text-ink-500">{rows.length} of {findings.length} reports</span>
            <Segmented size="sm" value={sort} onChange={setSort} options={[{ value: "priority", label: "Severity" }, { value: "newest", label: "Newest" }]} />
          </div>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Report ID</th><th>Title</th><th>Run / target</th><th>Severity</th><th>Recording</th><th>Reported / run started</th><th>Run status</th><th>Source worker</th></tr></thead>
              <tbody>{rows.map((finding) => (
                <tr key={`${finding.runId}:${finding.id}`} className="row-link" onClick={() => router.push(findingHref(finding.runId, finding.id))}>
                  <td className="font-mono text-xs text-ink-500"><Link href={findingHref(finding.runId, finding.id)} className="hover:underline">#{finding.id}</Link></td>
                  <td className="max-w-[360px]"><Link href={findingHref(finding.runId, finding.id)} className="font-medium text-ink-900 hover:underline">{finding.title}</Link><div className="text-2xs text-ink-400 truncate">{finding.url || "No tested URL recorded"}</div></td>
                  <td><div className="whitespace-nowrap">{targetLabel(finding.runPrompt)}</div><div className="text-2xs text-ink-400 font-mono">{finding.runId}</div></td>
                  <td><SeverityBadge severity={finding.severity} /></td>
                  <td><ReplayBadge bug={finding} runStatus={finding.runStatus} /></td>
                  <td className="text-ink-500 whitespace-nowrap">{formatDate(finding.reportedAt ?? finding.runCreatedAt)}{!finding.reportedAt && <div className="text-2xs text-ink-400">Run started</div>}</td>
                  <td><StatusBadge status={finding.runStatus} /></td>
                  <td><div className="whitespace-nowrap">{finding.sourceWorker ?? "Not recorded"}</div>{finding.sourceSessionId && <div className="text-2xs text-ink-400 font-mono">{finding.sourceSessionId}</div>}</td>
                </tr>
              ))}</tbody>
            </table>
            {!rows.length && <EmptyState icon={BugIcon} title={findings.length ? "No reports match these filters" : "No agent-reported findings yet"} body={findings.length ? "Clear or adjust your filters to see other reports." : "Start a run to explore your application. Findings will appear here when an agent reports them."} action={!findings.length && <Button variant="primary" onClick={() => router.push("/exploration")}>Start a new run</Button>} />}
          </div>
        </Card>
      </> : null}
    </>
  );
}
