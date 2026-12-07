"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Loader2, MessageSquareText, RotateCw } from "lucide-react";
import { toast } from "sonner";
import type { Session } from "@/lib/types";
import { sendGuidance } from "./data";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const ALL = "__all__";

const MAX_CHARS = 2000;

/**
 * Lets the run owner steer a running run ("skip the login flow", "also test X").
 * Once the run has ended, the same box starts a follow-up run from the original brief.
 */
export default function GuidanceBox({ run }: { run: Session }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [target, setTarget] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = run.status === "running";
  const reachable = (run.workers ?? []).filter((worker) => worker.status === "running" || worker.status === "queued");
  // A worker chosen earlier may have finished since; fall back to every worker.
  const workerId = reachable.some((worker) => worker.id === target) ? target : "";

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const message = text.trim();
    if (!message || sending) return;
    if (!running) {
      router.push(`/exploration?from=${encodeURIComponent(run.id)}&note=${encodeURIComponent(message)}`);
      return;
    }
    setSending(true);
    setError(null);
    try {
      await sendGuidance(run.id, message, workerId || undefined);
      setText("");
      const who = workerId ? reachable.find((worker) => worker.id === workerId)?.name ?? "The agent" : "Running agents";
      toast.success("Message sent to the agents", { description: `${who} will read it before their next action${workerId ? "" : "; agents that haven't started get it when they start"}. It shows in Activity as YOU once received.` });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <form onSubmit={submit} className="shrink-0 border-t bg-muted/30 p-3">
      <div className="mb-2 flex min-h-7 items-center gap-2">
        {running ? <MessageSquareText className="size-4 text-ai" /> : <RotateCw className="size-4 text-ai" />}
        <Label htmlFor="run-guidance" className="text-xs">{running ? "Message the agents" : "Follow-up run"}</Label>
        {running && (run.workers?.length ?? 0) > 1 && reachable.length > 0 && (
          <Select value={workerId || ALL} onValueChange={(value) => setTarget(value === ALL ? "" : value)} disabled={sending}>
            <SelectTrigger size="sm" className="ml-auto h-7 max-w-[180px] text-xs" aria-label="Send to"><SelectValue /></SelectTrigger>
            <SelectContent align="end">
              <SelectItem value={ALL}>All agents</SelectItem>
              {reachable.map((worker) => <SelectItem key={worker.id} value={worker.id}>{worker.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>
      <div className="flex items-end gap-2 rounded-xl border bg-background shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30">
        <Textarea
          id="run-guidance"
          rows={2}
          maxLength={MAX_CHARS}
          value={text}
          onChange={(event) => { setText(event.target.value); setError(null); }}
          onKeyDown={onKeyDown}
          disabled={sending}
          placeholder={running ? "e.g. Skip the login flow and test the dashboard instead" : "What should the next run do differently? You can edit it before it starts."}
          className="max-h-32 min-h-[56px] flex-1 resize-none border-0 bg-transparent text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <Button type="submit" size="icon-sm" aria-label={running ? "Send message to agents" : "Prepare follow-up run"} disabled={!text.trim() || sending} className="m-1.5 rounded-lg bg-ai text-white hover:bg-ai/90">
          {sending ? <Loader2 className="animate-spin" /> : <ArrowUp />}
        </Button>
      </div>
      {error
        ? <p role="alert" className="mt-1.5 text-xs leading-relaxed text-destructive">{error}</p>
        : <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{running ? "Skip a flow, change focus or add a scenario. Enter sends, Shift+Enter adds a line." : "Opens New test run with the original brief and this note, so you can add a test account first."}</p>}
    </form>
  );
}
