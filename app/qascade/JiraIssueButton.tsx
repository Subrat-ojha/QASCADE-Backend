"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2, Ticket } from "lucide-react";
import { toast } from "sonner";
import type { JiraIssueLink } from "@/lib/types";
import { createJiraIssue, getJiraIssue } from "./data";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type State = { loading: boolean; configured: boolean; projectKey?: string; issue: JiraIssueLink | null };

/** Files a finding to Jira once, then links to the created issue. */
export function JiraIssueButton({ sessionId, bugId }: { sessionId: string; bugId: number }) {
  const [state, setState] = useState<State>({ loading: true, configured: false, issue: null });
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, configured: false, issue: null });
    getJiraIssue(sessionId, bugId, controller.signal)
      .then((result) => setState({ loading: false, configured: result.configured, projectKey: result.projectKey, issue: result.issue }))
      .catch(() => { if (!controller.signal.aborted) setState({ loading: false, configured: false, issue: null }); });
    return () => controller.abort();
  }, [sessionId, bugId]);

  async function create() {
    setCreating(true);
    try {
      const result = await createJiraIssue(sessionId, bugId);
      setState((current) => ({ ...current, issue: result.issue }));
      const notes = [result.warning, result.attachmentError].filter(Boolean).join(" ");
      const title = result.existing ? `Already filed as ${result.issue.key}` : `Created Jira issue ${result.issue.key}`;
      if (notes) toast.warning(title, { description: notes }); else toast.success(title);
    } catch (cause) {
      toast.error("Could not create the Jira issue", { description: cause instanceof Error ? cause.message : undefined });
    } finally {
      setCreating(false);
    }
  }

  if (state.issue) {
    return (
      <Button variant="outline" asChild title="Open the Jira issue filed for this finding">
        <a href={state.issue.url} target="_blank" rel="noreferrer"><Ticket />{state.issue.key}<ExternalLink className="text-muted-foreground" /></a>
      </Button>
    );
  }
  if (!state.loading && !state.configured) {
    return (
      <Tooltip>
        <TooltipTrigger asChild><span tabIndex={0}><Button variant="outline" disabled><Ticket />Create Jira issue</Button></span></TooltipTrigger>
        <TooltipContent>Connect your Jira account in Settings → Integrations, or reconnect the connection linked to this run.</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Button variant="outline" disabled={state.loading || creating} onClick={() => void create()} title={state.projectKey ? `File this finding in Jira project ${state.projectKey}` : undefined}>
      {state.loading || creating ? <Loader2 className="animate-spin" /> : <Ticket />}
      {creating ? "Creating Jira issue…" : "Create Jira issue"}
    </Button>
  );
}
