"use client";

import { useState, type CSSProperties } from "react";
import { cn } from "cn";
import { Info } from "lucide-react";
import type { CaseCounts } from "@/lib/types";

type OutcomeKey = Exclude<keyof CaseCounts, "total">;

// Status colours, in bar order. Pending is striped: it has no result yet, and a pale solid would vanish on the surface.
const OUTCOMES: { key: OutcomeKey; label: string; fill: string }[] = [
  { key: "passed", label: "Passed", fill: "#059669" },
  { key: "failed", label: "Failed", fill: "#DC2626" },
  { key: "blocked", label: "Blocked", fill: "#F5B014" },
  { key: "not_applicable", label: "Not applicable", fill: "#94A3B8" },
  { key: "running", label: "Running", fill: "#3B6EF5" },
  { key: "pending", label: "Pending", fill: "repeating-linear-gradient(135deg, #94A3B8 0 2px, rgb(148 163 184 / .28) 2px 5px)" },
];

const share = (value: number, total: number) => {
  if (!total || !value) return "0%";
  const percent = (value / total) * 100;
  return percent < 1 ? "<1%" : `${Math.round(percent)}%`;
};

/** Part-to-whole view of tracked case outcomes: headline figure, thin segmented bar, and a legend that doubles as the table. */
export function CaseOutcomes({ totals, untracked }: { totals: CaseCounts; untracked: number }) {
  const [active, setActive] = useState<OutcomeKey | null>(null);
  const parts = OUTCOMES.filter((outcome) => totals[outcome.key] > 0);
  const summary = OUTCOMES.map((outcome) => `${outcome.label} ${totals[outcome.key]}`).join(", ");

  return (
    <div className="px-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <div className="text-xs text-muted-foreground">Passed</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-3xl font-semibold leading-none tracking-tight text-foreground">{totals.passed.toLocaleString()}</span>
            <span className="text-sm text-muted-foreground">of {totals.total.toLocaleString()} tracked {totals.total === 1 ? "case" : "cases"}</span>
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-muted-foreground">Pass share</div>
          <div className="mt-1 text-lg font-semibold leading-none text-foreground">{share(totals.passed, totals.total)}</div>
        </div>
      </div>

      <div role="group" aria-label={`Tracked case outcomes: ${summary}`} className="mt-4 flex h-5 items-center gap-[2px]" onMouseLeave={() => setActive(null)}>
        {parts.map((part, index) => {
          const value = totals[part.key];
          const dimmed = active !== null && active !== part.key;
          // Keep the tooltip inside the card: anchor it to the inner edge for parts near either end of the bar.
          const before = parts.slice(0, index).reduce((sum, item) => sum + totals[item.key], 0);
          const middle = totals.total ? (before + value / 2) / totals.total : 0.5;
          const anchor = middle < 0.2 ? "left-0" : middle > 0.8 ? "right-0" : "left-1/2 -translate-x-1/2";
          return (
            <button
              key={part.key}
              type="button"
              aria-label={`${part.label}: ${value} ${value === 1 ? "case" : "cases"}, ${share(value, totals.total)}`}
              onMouseEnter={() => setActive(part.key)}
              onFocus={() => setActive(part.key)}
              onBlur={() => setActive(null)}
              className="group relative flex h-full items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              style={{ flexGrow: value, flexBasis: 0, minWidth: 6 }}
            >
              <span className={cn("block h-2.5 w-full rounded-full transition-opacity", dimmed && "opacity-30")} style={{ background: part.fill } as CSSProperties} />
              {active === part.key && (
                <span role="tooltip" className={cn("pointer-events-none absolute bottom-full z-10 mb-1.5 whitespace-nowrap", anchor, "rounded-md border bg-popover px-2.5 py-1.5 text-left text-popover-foreground shadow-md")}>
                  <span className="flex items-center gap-1.5 text-xs font-medium text-foreground"><span className="size-2 rounded-full" style={{ background: part.fill }} />{part.label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground"><span className="font-semibold text-foreground">{value.toLocaleString()}</span> {value === 1 ? "case" : "cases"} · {share(value, totals.total)} of tracked</span>
                </span>
              )}
            </button>
          );
        })}
      </div>

      <ul className="mt-4 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
        {OUTCOMES.map((outcome) => {
          const value = totals[outcome.key];
          return (
            <li
              key={outcome.key}
              onMouseEnter={() => value && setActive(outcome.key)}
              onMouseLeave={() => setActive(null)}
              className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 -mx-2 text-xs transition-colors", value ? "hover:bg-muted/60" : "opacity-50", active === outcome.key && "bg-muted/60")}
            >
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: outcome.fill }} aria-hidden="true" />
              <span className="text-foreground">{outcome.label}</span>
              <span className="ml-auto font-semibold tabular-nums text-foreground">{value.toLocaleString()}</span>
              <span className="w-9 text-right tabular-nums text-muted-foreground">{share(value, totals.total)}</span>
            </li>
          );
        })}
      </ul>

      <p className="mt-3 flex items-start gap-1.5 border-t pt-3 text-xs leading-relaxed text-muted-foreground">
        <Info className="mt-px size-3 shrink-0" aria-hidden="true" />
        <span>
          A completed session is not a passed case; pending, blocked and untracked outcomes never count as passes.
          {untracked > 0 && ` Case tracking is unknown for ${untracked} legacy ${untracked === 1 ? "session" : "sessions"}, which ${untracked === 1 ? "is" : "are"} excluded.`}
        </span>
      </p>
    </div>
  );
}
