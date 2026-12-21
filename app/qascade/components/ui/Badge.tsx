"use client";

import type { ReactNode } from "react";
import { cn } from "cn";
import { Badge as UiBadge } from "@/components/ui/badge";
import type { Bug, SessionStatus, Severity, TestCase } from "@/lib/types";

/** QASCADE badges on top of the shadcn/ui Badge.
    Light theme: soft tinted pills. Dark theme: hue-on-same-hue text is hard to read, so pills sit on a
    neutral raised surface with near-white text and carry their colour in a dot (always shown in dark). */
type Tone = "gray" | "blue" | "green" | "red" | "amber" | "violet" | "orange";
const darkPill = "dark:border-white/10 dark:bg-white/[0.06] dark:text-neutral-200";
const tones: Record<Tone, string> = {
  gray: "border-border bg-muted text-muted-foreground dark:text-neutral-300",
  blue: cn("border-blue-500/20 bg-blue-500/10 text-blue-700", darkPill),
  green: cn("border-emerald-500/20 bg-emerald-500/10 text-emerald-700", darkPill),
  red: cn("border-red-500/20 bg-red-500/10 text-red-700", darkPill),
  amber: cn("border-amber-500/25 bg-amber-500/10 text-amber-800", darkPill),
  violet: cn("border-violet-500/20 bg-violet-500/10 text-violet-700", darkPill),
  orange: cn("border-orange-500/20 bg-orange-500/10 text-orange-700", darkPill),
};
const dots: Record<Tone, string> = { gray: "bg-muted-foreground/70", blue: "bg-blue-400", green: "bg-emerald-400", red: "bg-red-400", amber: "bg-amber-400", violet: "bg-violet-400", orange: "bg-orange-400" };

function Dot({ tone, pulse, darkOnly }: { tone: Tone; pulse?: boolean; darkOnly?: boolean }) {
  return (
    <span className={cn("relative size-1.5 shrink-0", darkOnly ? "hidden dark:flex" : "flex")}>
      {pulse && <span className={cn("absolute inline-flex size-full animate-ping rounded-full opacity-60", dots[tone])} />}
      <span className={cn("relative inline-flex size-1.5 rounded-full", dots[tone])} />
    </span>
  );
}

export function Badge({ tone = "gray", dot, pulse, children, className }: { tone?: Tone; dot?: boolean; pulse?: boolean; children: ReactNode; className?: string }) {
  return (
    <UiBadge variant="outline" className={cn("gap-1.5 font-medium", tones[tone], className)}>
      {(dot || tone !== "gray") && <Dot tone={tone} pulse={pulse} darkOnly={!dot} />}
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

const severityTone: Record<Severity, Tone> = { critical: "red", high: "orange", medium: "amber", low: "gray" };
export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  const label = severity.charAt(0).toUpperCase() + severity.slice(1);
  // Critical stays a solid red pill in both themes so it is never mistaken for a softer severity.
  if (severity === "critical") return <UiBadge variant="outline" className={cn("border-transparent bg-red-600 font-semibold text-white dark:bg-red-500/90", className)}>{label}</UiBadge>;
  return <Badge tone={severityTone[severity]} dot={severity !== "low"} className={className}>{label}</Badge>;
}

export function ReplayBadge({ bug, runStatus }: { bug: Bug; runStatus: SessionStatus }) {
  if (bug.replay?.kind === "reproduction" && bug.replay.segments.length) return <Badge tone="blue">Focused replay</Badge>;
  if (runStatus === "running") return <Badge tone="violet">Recording pending</Badge>;
  return <Badge tone="amber">No focused replay</Badge>;
}

export const severityColor: Record<Severity, string> = { critical: "#B91C1C", high: "#F97316", medium: "#FACC15", low: "#94A3B8" };
