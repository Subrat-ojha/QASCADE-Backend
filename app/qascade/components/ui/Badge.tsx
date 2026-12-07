"use client";

import type { ReactNode } from "react";
import { cn } from "cn";
import { Badge as UiBadge } from "@/components/ui/badge";
import type { Bug, SessionStatus, Severity, TestCase } from "@/lib/types";

/** QASCADE badges on top of the shadcn/ui Badge: soft tinted pills that read in both themes. */
type Tone = "gray" | "blue" | "green" | "red" | "amber" | "violet" | "orange";
const tones: Record<Tone, string> = {
  gray: "border-border bg-muted text-muted-foreground",
  blue: "border-blue-500/20 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  green: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  red: "border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300",
  amber: "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  violet: "border-violet-500/20 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  orange: "border-orange-500/20 bg-orange-500/10 text-orange-700 dark:text-orange-300",
};
const dots: Record<Tone, string> = { gray: "bg-muted-foreground/60", blue: "bg-blue-500", green: "bg-emerald-500", red: "bg-red-500", amber: "bg-amber-500", violet: "bg-violet-500", orange: "bg-orange-500" };

export function Badge({ tone = "gray", dot, pulse, children, className }: { tone?: Tone; dot?: boolean; pulse?: boolean; children: ReactNode; className?: string }) {
  return (
    <UiBadge variant="outline" className={cn("gap-1.5 font-medium", tones[tone], className)}>
      {dot && (
        <span className="relative flex size-1.5">
          {pulse && <span className={cn("absolute inline-flex size-full animate-ping rounded-full opacity-60", dots[tone])} />}
          <span className={cn("relative inline-flex size-1.5 rounded-full", dots[tone])} />
        </span>
      )}
      {children}
    </UiBadge>
  );
}

type Status = SessionStatus | TestCase["status"] | "queued";
const statusTone: Record<Status, Tone> = { running: "blue", complete: "gray", stopped: "amber", error: "red", queued: "gray", pending: "gray", passed: "green", failed: "red", blocked: "amber", not_applicable: "gray" };
const statusLabel: Record<Status, string> = { running: "Running", complete: "Completed", stopped: "Stopped", error: "Run error", queued: "Queued", pending: "Pending", passed: "Passed", failed: "Failed", blocked: "Blocked", not_applicable: "Not applicable" };
export function StatusBadge({ status, className }: { status: Status; className?: string }) {
  return <Badge tone={statusTone[status]} dot pulse={status === "running"} className={className}>{statusLabel[status]}</Badge>;
}

const severityTone: Record<Severity, string> = {
  critical: "border-transparent bg-red-600 text-white",
  high: tones.orange,
  medium: tones.amber,
  low: tones.gray,
};
export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  return <UiBadge variant="outline" className={cn("font-medium", severityTone[severity], className)}>{severity.charAt(0).toUpperCase() + severity.slice(1)}</UiBadge>;
}

export function ReplayBadge({ bug, runStatus }: { bug: Bug; runStatus: SessionStatus }) {
  if (bug.replay?.kind === "reproduction" && bug.replay.segments.length) return <Badge tone="blue">Focused replay</Badge>;
  if (runStatus === "running") return <Badge tone="violet">Recording pending</Badge>;
  return <Badge tone="amber">No focused replay</Badge>;
}

export const severityColor: Record<Severity, string> = { critical: "#B91C1C", high: "#F97316", medium: "#FACC15", low: "#94A3B8" };
