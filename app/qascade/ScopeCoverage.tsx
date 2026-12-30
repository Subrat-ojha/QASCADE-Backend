"use client";

import Link from "next/link";
import { Fragment, useMemo } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, ListChecks } from "lucide-react";
import { getCoreRowModel, getFilteredRowModel, getSortedRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Session, WorkerSummary } from "@/lib/types";
import { StatusBadge } from "./components/ui/Badge";

type Area = {
  worker: Pick<WorkerSummary, "id" | "name" | "scope" | "testCases">;
  observed: number;
  total: number;
  coverage: number | undefined;
};

function areas(run: Session): Area[] {
  const workers = run.workers?.filter(worker => !worker.verification) ?? (run.testCases?.length
    ? [{ id: run.id, name: run.workerName || "Unscoped cases", scope: undefined, testCases: run.testCases }] : []);
  return workers.map(worker => {
    const observed = worker.testCases.reduce((count, test) =>
      (test.status === "passed" || test.status === "failed") && test.notes?.trim() ? count + 1 : count, 0);
    const total = worker.testCases.length;
    return { worker, observed, total, coverage: total ? observed / total : undefined };
  });
}

const columns: ColumnDef<Area>[] = [
  { id: "Area", accessorFn: ({ worker }) => `${worker.name} ${worker.scope ?? ""}`, filterFn: "includesString" },
  { id: "Coverage", accessorKey: "coverage", sortingFn: "basic", sortUndefined: "last" },
];

export default function ScopeCoverage({ run }: { run: Session }) {
  const data = useMemo(() => areas(run), [run]);
  return <Card className="min-w-0 gap-3">
    <CardHeader>
      <CardTitle className="flex items-center gap-2 text-base"><ListChecks className="size-4 text-primary" />Test coverage by area</CardTitle>
      <CardDescription>{data.length ? "Passed or failed cases with recorded observations, out of all planned cases."
        : run.status === "running" && run.workers ? "Waiting for the test plan." : "Coverage unknown. No test areas were recorded for this run."}</CardDescription>
    </CardHeader>
    {!!data.length && <CardContent className="px-4"><AreaTable key={run.id} runId={run.id} data={data} /></CardContent>}
  </Card>;
}

function AreaTable({ runId, data }: { runId: string; data: Area[] }) {
  const table = useReactTable({
    data, columns, getRowId: area => area.worker.id,
    getCoreRowModel: getCoreRowModel(), getFilteredRowModel: getFilteredRowModel(), getSortedRowModel: getSortedRowModel(),
    getRowCanExpand: row => !!row.original.total, autoResetExpanded: false,
  });
  const rows = table.getRowModel().rows;
  return <>
    <Input type="search" className="mb-2 h-8" aria-label="Filter test areas" placeholder="Filter by agent or scope" onChange={event => table.getColumn("Area")?.setFilterValue(event.target.value)} />
    <Table aria-label="Test coverage by area" className="table-fixed">
      <TableHeader><TableRow>{table.getAllColumns().map(column => {
        const sort = column.getIsSorted();
        const Icon = sort === "asc" ? ArrowUp : sort === "desc" ? ArrowDown : ArrowUpDown;
        return <TableHead key={column.id} className="last:w-28 last:text-right" aria-sort={sort === "asc" ? "ascending" : sort === "desc" ? "descending" : "none"}>
          <button type="button" className="inline-flex h-8 items-center gap-1 text-xs hover:text-primary" onClick={column.getToggleSortingHandler()}>{column.id}<Icon aria-hidden className="size-3" /></button>
        </TableHead>;
      })}</TableRow></TableHeader>
      <TableBody>
        {!rows.length && <TableRow><TableCell colSpan={2} className="text-center text-muted-foreground">No matching areas</TableCell></TableRow>}
        {rows.map(row => {
          const { worker, observed, total, coverage } = row.original;
          const open = row.getIsExpanded();
          return <Fragment key={row.id}>
            <TableRow>
              <TableCell className="whitespace-normal">
                <button type="button" disabled={!total} aria-expanded={total ? open : undefined} onClick={row.getToggleExpandedHandler()} className="flex w-full items-start gap-1.5 text-left enabled:hover:text-primary">
                  {!!total && <ChevronRight aria-hidden className={`mt-0.5 size-4 shrink-0 ${open ? "rotate-90" : ""}`} />}
                  <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{worker.name}
                    {worker.scope && <span className={`mt-0.5 text-xs font-normal text-muted-foreground ${open || !total ? "block" : "line-clamp-2"}`}>{worker.scope}</span>}
                  </span>
                </button>
              </TableCell>
              <TableCell className="text-right tabular-nums">{coverage === undefined ? <span className="text-xs text-muted-foreground">Unknown</span> : <>
                <span className="mr-2 text-xs text-muted-foreground">{observed}/{total}</span>{Math.round(coverage * 100)}%
                <div aria-hidden className="mt-1 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${coverage * 100}%` }} /></div>
              </>}</TableCell>
            </TableRow>
            {open && <TableRow><TableCell colSpan={2} className="bg-muted/30 py-0 whitespace-normal">
              <ul className="max-h-64 divide-y overflow-y-auto">{worker.testCases.map(test => <li key={test.id}>
                <Link className="flex items-center justify-between gap-2 p-2 text-xs hover:text-primary focus-visible:outline-offset-[-2px]" href={`/scenarios?${new URLSearchParams({ session: runId, worker: worker.id, open: test.id })}`}>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{test.title}{(test.status === "passed" || test.status === "failed") && !test.notes?.trim() && <span className="block text-muted-foreground">No observation recorded</span>}</span>
                  <StatusBadge status={test.status} />
                </Link>
              </li>)}</ul>
            </TableCell></TableRow>}
          </Fragment>;
        })}
      </TableBody>
    </Table>
  </>;
}
