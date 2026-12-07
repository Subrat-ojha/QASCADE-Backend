"use client";

import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { Button } from "./Button";

export function LoadingState({ label = "Loading workspace data…" }: { label?: string }) {
  return <div role="status" className="flex items-center justify-center gap-2 px-6 py-14 text-sm text-ink-500"><Loader2 className="size-4 animate-spin" />{label}</div>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700"><div className="flex items-start gap-2"><AlertCircle className="mt-0.5 size-4 shrink-0" /><div className="flex-1"><p className="font-medium">Could not load this view</p><p className="mt-1 text-xs break-words">{message}</p></div>{onRetry && <Button size="xs" icon={RefreshCw} onClick={onRetry}>Retry</Button>}</div></div>;
}
