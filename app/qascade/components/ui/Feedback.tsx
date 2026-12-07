"use client";

import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function LoadingState({ label = "Loading workspace data…" }: { label?: string }) {
  return <div role="status" className="flex items-center justify-center gap-2 px-6 py-14 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{label}</div>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Alert variant="destructive">
      <AlertCircle />
      <AlertTitle>Could not load this view</AlertTitle>
      <AlertDescription>
        <p className="break-words">{message}</p>
        {onRetry && <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}><RefreshCw />Retry</Button>}
      </AlertDescription>
    </Alert>
  );
}
