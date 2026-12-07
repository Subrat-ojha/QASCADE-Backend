"use client";

import clsx from 'clsx';
import { Check, ChevronDown, type LucideIcon } from 'lucide-react';
import { cloneElement, isValidElement, useId, type ReactNode, type SelectHTMLAttributes } from 'react';

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={clsx('card', className)}>{children}</section>;
}

export function CardHeader({ title, icon: Icon, actions, sub }: { title: ReactNode; icon?: LucideIcon; actions?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card-header">
      <div className="flex items-center gap-2 min-w-0">
        {Icon && <Icon className="size-4 text-ink-400 shrink-0" strokeWidth={1.9} />}
        <h3 className="card-title truncate">{title}</h3>
        {sub && <span className="text-xs text-ink-400 truncate">{sub}</span>}
      </div>
      {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5">{eyebrow}</div>}
        <h1 className="text-xl font-semibold tracking-tight text-ink-900">{title}</h1>
        {description && <p className="mt-1 text-[13px] text-ink-500 max-w-3xl">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={clsx('relative', className)}>
      <select {...rest} className="input appearance-none pr-8 cursor-pointer">
        {children}
      </select>
      <ChevronDown className="size-3.5 text-ink-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={clsx('relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-brand-600' : 'bg-slate-300')}
    >
      <span className={clsx('absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-0.5')} />
    </button>
  );
}

export function Checkbox({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; description?: ReactNode }) {
  return (
    <label className="flex items-start gap-2.5 cursor-pointer select-none group">
      <span
        className={clsx(
          'mt-0.5 size-4 shrink-0 rounded-[4px] border flex items-center justify-center transition-colors',
          checked ? 'bg-brand-600 border-brand-600' : 'bg-white border-slate-300 group-hover:border-slate-400',
        )}
      >
        {checked && <Check className="size-3 text-snow" strokeWidth={3} />}
      </span>
      <input type="checkbox" className="sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        <span className="block text-[13px] text-ink-900">{label}</span>
        {description && <span className="block text-xs text-ink-500 mt-0.5">{description}</span>}
      </span>
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; icon?: LucideIcon }[];
  size?: 'sm' | 'md';
}) {
  return (
    <div className="inline-flex p-0.5 rounded-md bg-slate-900/[0.05] border border-white/60 backdrop-blur-sm">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={clsx(
            'inline-flex items-center gap-1.5 rounded-[5px] font-medium transition-colors',
            size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-3 text-[13px]',
            value === o.value ? 'bg-white text-ink-900 shadow-card' : 'text-ink-500 hover:text-ink-900',
          )}
        >
          {o.icon && <o.icon className="size-3.5" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: { value: T; label: ReactNode; count?: number }[];
  className?: string;
}) {
  return (
    <div className={clsx('flex items-center gap-5 border-b border-line', className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          onClick={() => onChange(t.value)}
          className={clsx(
            'relative h-10 inline-flex items-center gap-1.5 text-[13px] font-medium transition-colors',
            value === t.value ? 'text-ink-900' : 'text-ink-500 hover:text-ink-900',
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={clsx('px-1.5 rounded text-2xs font-semibold', value === t.value ? 'bg-ink-900 text-snow' : 'bg-slate-100 text-ink-500')}>{t.count}</span>
          )}
          {value === t.value && <span className="absolute -bottom-px left-0 right-0 h-0.5 bg-brand-600 rounded-full" />}
        </button>
      ))}
    </div>
  );
}

export function ProgressBar({ value, tone = 'brand', className }: { value: number; tone?: 'brand' | 'ai' | 'green' | 'red' | 'amber'; className?: string }) {
  const colors = { brand: 'bg-brand-600', ai: 'bg-ai-500', green: 'bg-emerald-500', red: 'bg-red-500', amber: 'bg-amber-500' };
  return (
    <div className={clsx('h-1.5 w-full rounded-full bg-slate-100 overflow-hidden', className)}>
      <div className={clsx('h-full rounded-full transition-[width] duration-500', colors[tone])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6">
      <div className="size-10 rounded-lg bg-slate-100 border border-line flex items-center justify-center mb-3">
        <Icon className="size-5 text-ink-400" />
      </div>
      <div className="text-[13px] font-semibold text-ink-900">{title}</div>
      {body && <p className="text-xs text-ink-500 mt-1 max-w-sm">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function KeyValue({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-2xs font-medium uppercase tracking-wide text-ink-400">{label}</dt>
      <dd className="mt-1 text-[13px] text-ink-900 break-words">{children}</dd>
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  const generatedId = useId();
  const control = isValidElement<{ id?: string }>(children) ? children : null;
  const id = control?.props.id ?? generatedId;
  return (
    <div className={className}>
      <label className="label" htmlFor={id}>{label}</label>
      {control ? cloneElement(control, { id }) : children}
      {hint && <p className="mt-1 text-xs text-ink-400">{hint}</p>}
    </div>
  );
}
