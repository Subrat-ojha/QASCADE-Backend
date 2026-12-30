"use client";

import { ArrowLeft, Camera, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Copy, Download, ExternalLink, Film, Globe, Info, ListOrdered, PanelsTopLeft, XCircle } from "lucide-react";
import { toast } from "sonner";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { BugReplay } from "@/app/bug-replay";
import { verificationLabel } from "@/lib/quality-report";
import { useSession } from "./data";
import { JiraIssueButton } from "./JiraIssueButton";
import { artifactUrl, caseRows, findingHref, findingKey, formatDate, runHref, runTitle } from "./format";
import { Badge, ReplayBadge, SeverityBadge, StatusBadge } from "./components/ui/Badge";
import { ErrorState } from "./components/ui/Feedback";
import { EmptyState, KeyValue } from "./components/ui/Primitives";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type EvidenceTab = "screenshot" | "recording" | "both";

export default function BugDetail() {
  const { sessionId, bugId } = useParams<{ sessionId: string; bugId: string }>();
  const { session, loading, error, refresh } = useSession(sessionId);
  const router = useRouter();
  const [tab, setTab] = useState<EvidenceTab>("recording");
  const numericId = /^\d+$/.test(bugId) && Number.isSafeInteger(Number(bugId)) ? Number(bugId) : null;
  const bug = numericId === null ? undefined : session?.bugs.find((finding) => finding.id === numericId);

  if (loading && !session) return <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-36 rounded-xl" /><div className="grid gap-4 xl:grid-cols-[1fr_340px]"><Skeleton className="h-96 rounded-xl" /><Skeleton className="h-96 rounded-xl" /></div></div>;
  if (error) return <ErrorState message={error} onRetry={() => void refresh()} />;
  if (!session || !bug) return <Card><EmptyState icon={CircleAlert} title="Finding not found" body="This report ID does not exist in the selected run. Findings are identified by both their parent run and numeric report ID." action={<Button variant="outline" asChild><Link href={`/bugs?session=${encodeURIComponent(sessionId)}`}>Back to this run's findings</Link></Button>} /></Card>;

  const sourceId = bug.sourceSessionId ?? session.id;
  const screenshot = bug.screenshot ? artifactUrl(sourceId, bug.screenshot) : null;
  const index = session.bugs.findIndex((finding) => finding.id === bug.id);
  const relatedCases = caseRows(session).filter((test) => test.bugIds?.includes(bug.id));
  const reportedAt = session.events.find((event) => event.type === "bug" && event.bugId === bug.id)?.at;
  const reportsHref = `/bugs?session=${encodeURIComponent(session.id)}`;
  async function copy(text: string, label: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser context.");
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch (cause) {
      toast.error("Could not copy", { description: cause instanceof Error ? cause.message : "Check clipboard permissions and try again." });
    }
  }
  const reportText = `QASCADE agent-reported finding ${findingKey(session.id, bug.id)}\n${bug.title}\nSeverity: ${bug.severity}\nParent run: ${session.id}\nSource worker: ${bug.sourceWorker ?? "Not recorded"}\nSource session: ${sourceId}\nURL: ${bug.url}\n\n${bug.description}\n\nExpected: ${bug.expected}\nActual: ${bug.actual}\n\nSteps:\n${bug.steps.map((step, position) => `${position + 1}. ${step}`).join("\n")}`;
  const check = bug.verification;
  const checkLabel = verificationLabel(check);
  const assessment = [
    `Independent verification: ${checkLabel}${check ? ` by ${check.workerId}\n${check.notes}` : ""}`,
    bug.businessImpact && `Business impact: ${bug.businessImpact}`,
    bug.causeHypothesis && `Root cause hypothesis (unconfirmed): ${bug.causeHypothesis}`,
  ].filter(Boolean).join("\n\n");
  const screenshotPanel = screenshot ? (
    <figure>
      <a href={screenshot} target="_blank" rel="noreferrer" className="flex items-center justify-center overflow-hidden rounded-lg border bg-muted"><img src={screenshot} alt={`Recorded screenshot for ${bug.title}`} className="block h-auto max-h-[48vh] w-auto max-w-full object-contain" /></a>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="mr-auto font-mono">{bug.screenshot}</span>
        <a href={screenshot} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><ExternalLink className="size-3" />Full size</a>
        <a href={screenshot} download={bug.screenshot} className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><Download className="size-3" />Download</a>
      </figcaption>
    </figure>
  ) : <EmptyState icon={Camera} title="No screenshot saved" body="This finding has no screenshot attached. Check the recording or the source run for other evidence." />;
  const sourceLink = (id: string) => <Link href={runHref(id)} className="font-mono text-xs break-all text-primary hover:underline">{id}</Link>;

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2 text-muted-foreground"><Link href={reportsHref}><ArrowLeft />Findings from this run</Link></Button>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" aria-label="Previous finding" disabled={index <= 0} onClick={() => router.push(findingHref(session.id, session.bugs[index - 1].id))}><ChevronLeft /></Button>
          <span className="px-1.5 text-xs text-muted-foreground tabular-nums">{index + 1} of {session.bugs.length}</span>
          <Button variant="outline" size="icon-sm" aria-label="Next finding" disabled={index >= session.bugs.length - 1} onClick={() => router.push(findingHref(session.id, session.bugs[index + 1].id))}><ChevronRight /></Button>
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm text-muted-foreground">{findingKey(session.id, bug.id)}</span><SeverityBadge severity={bug.severity} /><Badge tone="blue">Agent-reported</Badge><ReplayBadge bug={bug} runStatus={session.status} /></div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{bug.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{runTitle(session.prompt)} · {bug.sourceWorker ?? "Source agent not recorded"}{reportedAt ? ` · reported ${formatDate(reportedAt)}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <JiraIssueButton sessionId={session.id} bugId={bug.id} />
          <Button variant="outline" onClick={() => void copy(`${reportText}\n\n${assessment}`, "Report")}><Copy />Copy report</Button>
          <Button asChild><Link href={runHref(session.id)}><ExternalLink />Open run</Link></Button>
        </div>
      </div>

      <Alert className="mt-5 border-primary/20 bg-primary/5">
        <Info />
        <AlertTitle>Independent verification: {checkLabel}</AlertTitle>
        <AlertDescription>
          {check ? (
            <>
              <p className="whitespace-pre-wrap wrap-anywhere">{check.notes}</p>
              {check.status === "not_reproduced" && <p>A separate attempt did not reproduce the issue. This does not establish a fix.</p>}
              <div className="flex flex-wrap items-center gap-2">Verifier: {sourceLink(check.workerId)}
                {check.screenshot && <a href={artifactUrl(check.workerId, check.screenshot)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Verifier screenshot <ExternalLink className="size-3" /></a>}
              </div>
            </>
          ) : "The testing agent reported this finding. A recording alone does not confirm reproducibility."}
        </AlertDescription>
      </Alert>

      <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Card className="gap-0 overflow-hidden py-0">
            <Tabs value={tab} onValueChange={(value) => setTab(value as EvidenceTab)} className="gap-0" id="bug-evidence">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <h2 className="text-sm font-semibold">Evidence</h2>
                <TabsList>
                  <TabsTrigger value="recording"><Film />Recording</TabsTrigger>
                  <TabsTrigger value="screenshot"><Camera />Screenshot</TabsTrigger>
                  <TabsTrigger value="both" className="hidden sm:inline-flex"><PanelsTopLeft />Side by side</TabsTrigger>
                </TabsList>
              </div>
              <TabsContent value="recording" className="p-4"><BugReplay key={`${session.id}:${bug.id}`} bug={bug} session={session} /></TabsContent>
              <TabsContent value="screenshot" className="p-4">{screenshotPanel}</TabsContent>
              <TabsContent value="both" className="p-4"><div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2"><div className="min-w-0">{screenshotPanel}</div><div className="min-w-0"><BugReplay key={`${session.id}:${bug.id}`} bug={bug} session={session} /></div></div></TabsContent>
            </Tabs>
          </Card>

          <Card>
            <CardHeader><CardTitle>Description</CardTitle></CardHeader>
            <CardContent>
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{bug.description || "No description recorded."}</p>
              {bug.businessImpact && <div className="mt-4"><h3 className="text-sm font-semibold">Reported business impact</h3><p className="mt-1 text-sm whitespace-pre-wrap wrap-anywhere">{bug.businessImpact}</p></div>}
              {bug.causeHypothesis && <div className="mt-4"><h3 className="text-sm font-semibold">Root cause hypothesis (unconfirmed)</h3><p className="mt-1 text-sm whitespace-pre-wrap wrap-anywhere">{bug.causeHypothesis}</p></div>}
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3"><div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-3.5" />Expected</div><p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap">{bug.expected || "Not recorded."}</p></div>
                <div className="rounded-lg border border-red-500/25 bg-red-500/5 p-3"><div className="flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400"><XCircle className="size-3.5" />Actual</div><p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap">{bug.actual || "Not recorded."}</p></div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><ListOrdered className="size-4 text-muted-foreground" />Steps to reproduce</CardTitle>
              {bug.steps.length > 0 && <CardAction><Button size="sm" variant="ghost" onClick={() => void copy(bug.steps.map((step, position) => `${position + 1}. ${step}`).join("\n"), "Steps")}><Copy />Copy</Button></CardAction>}
            </CardHeader>
            <CardContent>
              <ol className="space-y-2.5">
                {bug.steps.map((step, position) => <li key={position} className="flex gap-3 text-sm"><span className="mt-px flex size-6 shrink-0 items-center justify-center rounded-full border bg-muted text-xs font-semibold text-muted-foreground">{position + 1}</span><span className="pt-0.5">{step}</span></li>)}
                {!bug.steps.length && <li className="text-sm text-muted-foreground">No reproduction steps recorded.</li>}
              </ol>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Details</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-4">
                <KeyValue label="Severity"><SeverityBadge severity={bug.severity} /></KeyValue>
                <KeyValue label="Agent">{bug.sourceWorker ?? "Not recorded"}</KeyValue>
                <div className="col-span-2"><KeyValue label="Tested URL"><span className="inline-flex items-start gap-1 font-mono text-xs break-all"><Globe className="mt-0.5 size-3 shrink-0 text-muted-foreground" />{bug.url || "Not recorded"}</span></KeyValue></div>
                <KeyValue label="Screenshot">{bug.screenshot ? "Saved" : "Not attached"}</KeyValue>
                <KeyValue label="Recording"><ReplayBadge bug={bug} runStatus={session.status} /></KeyValue>
              </dl>
              <Separator className="my-4" />
              <dl className="grid grid-cols-2 gap-4">
                <KeyValue label="Run status"><StatusBadge status={session.status} /></KeyValue>
                <KeyValue label="Run started">{formatDate(session.createdAt)}</KeyValue>
                <div className="col-span-2"><KeyValue label="Parent run">{sourceLink(session.id)}</KeyValue></div>
                <div className="col-span-2"><KeyValue label={<Tooltip><TooltipTrigger className="cursor-help underline decoration-dotted underline-offset-2">Source session</TooltipTrigger><TooltipContent>The agent browser session that captured the screenshot and recording.</TooltipContent></Tooltip>}>{sourceLink(sourceId)}</KeyValue></div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Linked test cases</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {relatedCases.length ? relatedCases.map((test) => (
                <Link key={`${test.workerId}:${test.id}`} href={`/scenarios?session=${encodeURIComponent(session.id)}&worker=${encodeURIComponent(test.workerId)}&open=${encodeURIComponent(test.id)}`} className="block rounded-lg border p-3 transition-colors hover:bg-muted/50">
                  <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs text-muted-foreground">{test.id}</span><StatusBadge status={test.status} /></div>
                  <div className="mt-1 text-sm font-medium">{test.title}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{test.workerName}</div>
                </Link>
              )) : <p className="text-sm text-muted-foreground">No recorded test case links to this finding. This says nothing about regression coverage.</p>}
            </CardContent>
          </Card>

          <Card className="bg-muted/30 shadow-none">
            <CardHeader><CardTitle className="text-sm">Evidence scope</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs leading-relaxed text-muted-foreground">
              <p>The evidence tabs show the reporting agent’s artifacts. An independent check can assess reproducibility, not prove a root cause.</p>
              <p>Exact duplicates are merged, but overlapping reports can remain; review the parent run for context.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
