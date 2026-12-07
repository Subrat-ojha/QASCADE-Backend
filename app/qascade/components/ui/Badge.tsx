"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import type { Bug, SessionStatus, Severity, TestCase } from "@/lib/types";

type Tone = "gray" | "blue" | "green" | "red" | "amber" | "violet" | "orange";
const tones: Record<Tone, string> = {
  gray: "bg-slate-100 text-slate-700 border-slate-200",
  blue: "bg-brand-50 text-brand-700 border-brand-100",
  green: "bg-emerald-50 text-emerald-700 border-emerald-100",
  red: "bg-red-50 text-red-700 border-red-100",
  amber: "bg-amber-50 text-amber-800 border-amber-100",
  violet: "bg-ai-50 text-ai-700 border-ai-100",
  orange: "bg-orange-50 text-orange-700 border-orange-100",
};
const dots: Record<Tone, string> = { gray: "bg-slate-400", blue: "bg-brand-500", green: "bg-emerald-500", red: "bg-red-500", amber: "bg-amber-500", violet: "bg-ai-500", orange: "bg-orange-500" };

export function Badge({ tone = "gray", dot, pulse, children, className }: { tone?: Tone; dot?: boolean; pulse?: boolean; children: ReactNode; className?: string }) {
  return <span className={clsx("inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap", tones[tone], className)}>{dot && <span className={clsx("size-1.5 rounded-full", dots[tone], pulse && "animate-pulse")} />}{children}</span>;
}

type Status = SessionStatus | TestCase["status"] | "queued";
const statusTone: Record<Status, Tone> = { running: "blue", complete: "gray", stopped: "amber", error: "red", queued: "gray", pending: "gray", passed: "green", failed: "red", blocked: "amber", not_applicable: "gray" };
const statusLabel: Record<Status, string> = { running: "Running", complete: "Completed", stopped: "Stopped", error: "Run error", queued: "Queued", pending: "Pending", passed: "Passed", failed: "Failed", blocked: "Blocked", not_applicable: "Not applicable" };
export function StatusBadge({ status }: { status: Status }) {
  return <Badge tone={statusTone[status]} dot pulse={status === "running"}>{statusLabel[status]}</Badge>;
}

const severityTone: Record<Severity, Tone> = { critical: "red", high: "orange", medium: "amber", low: "gray" };
export function SeverityBadge({ severity }: { severity: Severity }) {
  return <Badge tone={severityTone[severity]}>{severity.charAt(0).toUpperCase() + severity.slice(1)}</Badge>;
}

export function ReplayBadge({ bug, runStatus }: { bug: Bug; runStatus: SessionStatus }) {
  if (bug.replay?.kind === "reproduction" && bug.replay.segments.length) return <Badge tone="blue">Focused replay</Badge>;
  if (runStatus === "running") return <Badge tone="gray">Recording pending</Badge>;
  return <Badge tone="amber">No focused replay</Badge>;
}

export const severityColor: Record<Severity, string> = { critical: "rgb(var(--c-red-600))", high: "rgb(var(--c-orange-600))", medium: "rgb(var(--c-amber-600))", low: "rgb(var(--c-slate-400))" };
