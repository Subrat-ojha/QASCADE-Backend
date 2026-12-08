"use client";

import { Bug as BugIcon, Plus, Search, X } from "lucide-react";
import { cn } from "cn";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { Severity } from "@/lib/types";
import { useFindings } from "./data";
import { findingHref, findingKey, formatDate, runTitle, targetLabel } from "./format";
import { ReplayBadge, SeverityBadge, StatusBadge } from "./components/ui/Badge";
import { ErrorState } from "./components/ui/Feedback";
import { EmptyState, PageHeader, Segmented } from "./components/ui/Primitives";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];
const accent: Record<Severity, string> = { critical: "bg-red-600", high: "bg-orange-500", medium: "bg-amber-400", low: "bg-slate-400" };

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
      (!query || `${finding.id} ${findingKey(finding.runId, finding.id)} ${finding.title} ${finding.description} ${finding.url} ${finding.runId} ${finding.sourceWorker ?? ""} ${finding.sourceSessionId ?? ""}`.toLowerCase().includes(query)),
    ).sort((a, b) => {
      const time = (b.reportedAt ?? b.runCreatedAt) - (a.reportedAt ?? a.runCreatedAt);
      return sort === "newest" ? time : SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || time;
    });
  }, [findings, q, severity, run, target, sort]);
  const anyFilter = severity !== "all" || run !== "all" || target !== "all" || q;

  return (
    <>
      <PageHeader
        title="Findings"
        description="Bugs reported by agents across your runs. Exact duplicates are merged within a run; overlapping reports may remain. Findings are not independently verified."
        actions={<Button asChild><Link href="/exploration"><Plus />New test run</Link></Button>}
      />
      {error && <div className="mb-4"><ErrorState message={error} onRetry={() => void refresh()} /></div>}
      {loading && !findings.length ? (
        <div className="space-y-4"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{SEVERITIES.map((value) => <Skeleton key={value} className="h-[84px] rounded-xl" />)}</div><Skeleton className="h-80 rounded-xl" /></div>
      ) : !error || findings.length ? <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {SEVERITIES.map((value) => {
            const active = severity === value;
            return (
              <button key={value} type="button" aria-pressed={active} onClick={() => setFilter("severity", active ? "all" : value)} className={cn("relative overflow-hidden rounded-xl border bg-card px-4 py-3.5 text-left shadow-xs transition-all outline-none hover:shadow-sm focus-visible:ring-[3px] focus-visible:ring-ring/50", active && "border-primary ring-[3px] ring-primary/20")}>
                <span className={cn("absolute inset-y-0 left-0 w-1", accent[value])} aria-hidden="true" />
                <div className="text-sm font-medium text-muted-foreground capitalize">{value}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{findings.filter((finding) => finding.severity === value).length}</div>
              </button>
            );
          })}
        </div>
        <Card className="mt-4 gap-0 overflow-hidden py-0">
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
            <div className="relative w-full sm:w-64"><Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search findings" className="h-8 pl-8" placeholder="Search ID, title, URL or agent" value={q} onChange={(event) => setQ(event.target.value)} /></div>
            <Select value={severity} onValueChange={(value) => setFilter("severity", value)}>
              <SelectTrigger size="sm" className="w-36" aria-label="Severity"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All severities</SelectItem>{SEVERITIES.map((value) => <SelectItem key={value} value={value}><span className={cn("size-2 rounded-full", accent[value])} />{value[0].toUpperCase() + value.slice(1)}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={run} onValueChange={(value) => setFilter("session", value)}>
              <SelectTrigger size="sm" className="w-56" aria-label="Run"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All runs</SelectItem>{runs.map((finding) => <SelectItem key={finding.runId} value={finding.runId}><span className="truncate">{runTitle(finding.runPrompt)}</span><span className="text-muted-foreground">· {formatDate(finding.runCreatedAt)}</span></SelectItem>)}</SelectContent>
            </Select>
            <Select value={target} onValueChange={(value) => setFilter("target", value)}>
              <SelectTrigger size="sm" className="w-44" aria-label="Target"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All targets</SelectItem>{targets.map((label) => <SelectItem key={label} value={label}>{label}</SelectItem>)}</SelectContent>
            </Select>
            {anyFilter && <Button size="sm" variant="ghost" onClick={() => { setQ(""); router.replace("/bugs", { scroll: false }); }}><X />Clear</Button>}
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">{rows.length} of {findings.length}</span>
            <Segmented size="sm" value={sort} onChange={setSort} options={[{ value: "priority", label: "Severity" }, { value: "newest", label: "Newest" }]} />
          </div>
          <Table>
            <TableHeader><TableRow className="bg-muted/40 hover:bg-muted/40"><TableHead className="pl-4">ID</TableHead><TableHead>Finding</TableHead><TableHead>Run / target</TableHead><TableHead>Severity</TableHead><TableHead>Evidence</TableHead><TableHead>Reported</TableHead><TableHead>Run status</TableHead><TableHead className="pr-4">Agent</TableHead></TableRow></TableHeader>
            <TableBody>{rows.map((finding) => (
              <TableRow key={`${finding.runId}:${finding.id}`} className="cursor-pointer" onClick={() => router.push(findingHref(finding.runId, finding.id))}>
                <TableCell className="pl-4 font-mono text-xs text-muted-foreground"><Link href={findingHref(finding.runId, finding.id)} className="hover:underline" onClick={(event) => event.stopPropagation()}>{findingKey(finding.runId, finding.id)}</Link></TableCell>
                <TableCell className="max-w-[380px]"><Link href={findingHref(finding.runId, finding.id)} className="block truncate font-medium hover:underline" onClick={(event) => event.stopPropagation()}>{finding.title}</Link><div className="truncate text-xs text-muted-foreground">{finding.url || "No tested URL recorded"}</div></TableCell>
                <TableCell><div className="max-w-[200px] truncate">{targetLabel(finding.runPrompt)}</div><div className="font-mono text-xs text-muted-foreground">{finding.runId.slice(0, 12)}</div></TableCell>
                <TableCell><SeverityBadge severity={finding.severity} /></TableCell>
                <TableCell><ReplayBadge bug={finding} runStatus={finding.runStatus} /></TableCell>
                <TableCell className="text-muted-foreground">{formatDate(finding.reportedAt ?? finding.runCreatedAt)}{!finding.reportedAt && <div className="text-xs">Run started</div>}</TableCell>
                <TableCell><StatusBadge status={finding.runStatus} /></TableCell>
                <TableCell className="pr-4">{finding.sourceWorker ?? <span className="text-muted-foreground">Not recorded</span>}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
          {!rows.length && <EmptyState icon={BugIcon} title={findings.length ? "No findings match these filters" : "No findings yet"} body={findings.length ? "Clear or adjust the filters to see other reports." : "Start a run to explore your application. Findings appear here when an agent reports one."} action={findings.length ? <Button variant="outline" onClick={() => { setQ(""); router.replace("/bugs", { scroll: false }); }}>Clear filters</Button> : <Button asChild><Link href="/exploration">New test run</Link></Button>} />}
        </Card>
      </> : null}
    </>
  );
}
