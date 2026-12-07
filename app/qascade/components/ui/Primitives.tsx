"use client";

import type { LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "cn";
import { Checkbox as UiCheckbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/**
 * Legacy QASCADE layout primitives restyled with shadcn/ui tokens so every screen shares one look.
 * New screens should compose `@/components/ui/*` directly.
 */
export function PageHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Checkbox({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; description?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5">
      <UiCheckbox id={id} checked={checked} onCheckedChange={(value) => onChange(value === true)} className="mt-0.5" />
      <div className="grid gap-1">
        <Label htmlFor={id} className="cursor-pointer font-normal">{label}</Label>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; icon?: LucideIcon }[]; size?: "sm" | "md" }) {
  return (
    <ToggleGroup type="single" variant="outline" size="sm" value={value} onValueChange={(next) => { if (next) onChange(next as T); }} className={cn(size === "sm" && "[&_button]:h-7 [&_button]:px-2 [&_button]:text-xs")}>
      {options.map((option) => (
        <ToggleGroupItem key={option.value} value={option.value} className="gap-1.5 px-3 data-[state=on]:bg-accent data-[state=on]:font-medium">
          {option.icon && <option.icon />}
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function ProgressBar({ value, tone = "brand", className }: { value: number; tone?: "brand" | "ai" | "green" | "red" | "amber"; className?: string }) {
  const colors = { brand: "bg-primary", ai: "bg-ai", green: "bg-emerald-500", red: "bg-red-500", amber: "bg-amber-500" };
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div className={cn("h-full rounded-full transition-[width] duration-500", colors[tone])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 flex size-11 items-center justify-center rounded-xl border bg-muted/60">
        <Icon className="size-5 text-muted-foreground" />
      </div>
      <div className="text-sm font-semibold">{title}</div>
      {body && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function KeyValue({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm break-words">{children}</dd>
    </div>
  );
}
