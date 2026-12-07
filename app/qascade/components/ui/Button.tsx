"use client";

import clsx from 'clsx';
import { Loader2, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'ai' | 'dark';
type Size = 'xs' | 'sm' | 'md';

const variants: Record<Variant, string> = {
  primary: 'bg-brand-600 text-snow hover:bg-brand-700 border border-brand-700/40 shadow-card',
  secondary: 'bg-white/80 backdrop-blur-sm text-ink-700 hover:bg-white border border-line shadow-card',
  ghost: 'text-ink-700 hover:bg-ink-900/[0.04] border border-transparent',
  danger: 'bg-white/80 backdrop-blur-sm text-red-600 hover:bg-red-50 border border-red-200',
  ai: 'bg-ai-600 text-snow hover:bg-ai-700 border border-ai-700/40 shadow-card',
  dark: 'bg-navy-900 text-snow hover:bg-navy-800 border border-navy-700',
};
const sizes: Record<Size, string> = {
  xs: 'h-7 px-2 text-xs gap-1',
  sm: 'h-8 px-2.5 text-[13px] gap-1.5',
  md: 'h-9 px-3.5 text-[13px] gap-2',
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
  loading?: boolean;
  children?: ReactNode;
}

export function Button({ variant = 'secondary', size = 'sm', icon: Icon, iconRight: IconRight, loading, className, children, disabled, ...rest }: Props) {
  return (
    <button
      type="button"
      className={clsx(
        'inline-flex items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-200',
        variants[variant],
        sizes[size],
        className,
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Loader2 className="size-3.5 animate-spin" /> : Icon ? <Icon className="size-3.5 shrink-0" strokeWidth={2} /> : null}
      {children}
      {IconRight && <IconRight className="size-3.5 shrink-0" strokeWidth={2} />}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, active, ...rest }: { icon: LucideIcon; label: string; active?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      data-tip={label}
      aria-label={label}
      className={clsx(
        'tip inline-flex items-center justify-center size-8 rounded-md disabled:opacity-40 disabled:pointer-events-none text-ink-500 hover:text-ink-900 hover:bg-ink-900/[0.04] transition-colors',
        active && 'bg-ink-900/[0.05] text-ink-900',
        className,
      )}
      {...rest}
    >
      <Icon className="size-4" strokeWidth={1.9} />
    </button>
  );
}
