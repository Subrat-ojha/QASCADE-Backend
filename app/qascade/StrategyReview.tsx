"use client";

import { useState } from "react";
import Link from "next/link";
import { findingHref, formatDate, runHref } from "./format";
import { ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { Session } from "@/lib/types";
import { requestJson } from "./data";
import QualityReport from "./QualityReport";
import ReviewedLessons from "./ReviewedLessons";

export default function StrategyReview({ run }: { run: Session }) {
  const { strategy, status, memory } = run;
  const active = status === "running";
  const waiting = active && strategy?.review === "waiting";
  const [open, setOpen] = useState(waiting);
  const [answers, setAnswers] = useState(() => strategy?.questions.map(() => "") ?? []);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const label = waiting ? "Review & approve" : active ? "QA strategy" : "Quality report";
  async function approve() {
    setSubmitted(true);
    setError("");
    try {
      await requestJson(`/api/sessions/${encodeURIComponent(run.id)}/strategy`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers }),
      });
      setOpen(false);
    } catch (cause) {
      setSubmitted(false);
      setError(cause instanceof Error ? cause.message : "Could not approve strategy.");
    }
  }
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button variant={waiting ? "default" : "outline"} size="sm"><ClipboardCheck />{label}</Button></DialogTrigger>
    <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{active ? "QA strategy" : "Quality report"}{strategy && <span className="ml-2 text-sm font-normal capitalize text-muted-foreground">{strategy.domain}</span>}</DialogTitle>
        <DialogDescription>{waiting ? `Discovery finished. Testing waits for approval until ${new Date(strategy.reviewUntil!).toLocaleTimeString()}. Close this window and stop the run to decline.` : active ? "Planned checks are hypotheses. Outcomes require browser evidence." : "Review observed outcomes, remaining risk and next steps."}</DialogDescription>
      </DialogHeader>
      {!active && <QualityReport run={run} />}
      {memory && <details className="space-y-2 rounded-md border p-3 text-sm wrap-anywhere">
        <summary className="cursor-pointer font-medium">QA memory · {memory.sources.length} prior {memory.sources.length === 1 ? "run" : "runs"} · {memory.origin}</summary>
        {memory.sources.length === 0 ? <p>No matching completed explorations found. The planner used no history.</p> : <>
          <p className="text-xs text-muted-foreground">Planning hints only. Past results do not count toward this run’s coverage.</p>
          <div className="flex flex-wrap gap-3">{memory.sources.map(source => <Link key={source.id} className="text-primary underline" href={runHref(source.id)}>{formatDate(source.createdAt)} · {source.id.slice(0, 8)}</Link>)}</div>
          {!!memory.defects.length && <section><h3 className="font-semibold">Previously reproduced findings</h3>
            {memory.defects.map(item => <p key={`${item.runId}-${item.bugId}`}><Link className="text-primary underline" href={findingHref(item.runId, item.bugId)}>{item.title}</Link> · {item.runs} {item.runs === 1 ? "run" : "runs"}</p>)}
          </section>}
          {!!memory.retests.length && <section><h3 className="font-semibold">Latest Jira fix checks in this history</h3>
            {memory.retests.map(item => <p key={item.key}><Link className="text-primary underline" href={runHref(item.runId)}>{item.key}</Link> · {item.outcome.replaceAll("_", " ")}</p>)}
          </section>}
          {!!memory.techniques.length && <section><h3 className="font-semibold">Cases linked to reproduced findings / cases checked</h3>
            {memory.techniques.map(item => <p key={item.technique}>{item.technique}: {item.linked} / {item.checked}</p>)}
          </section>}
          {!!memory.workflows.length && <section><h3 className="font-semibold">Previously checked workflows</h3>
            {memory.workflows.map(item => <p key={item.title}><Link className="hover:underline" href={runHref(item.runId)}>{item.title}</Link></p>)}
          </section>}
        </>}
      </details>}
      {strategy && <details open={active} className="space-y-4 text-sm wrap-anywhere">
        <summary className="cursor-pointer font-semibold">Test strategy · {strategy.review === "waiting" && !active ? "not approved" : strategy.review ?? "automatic"}</summary>
        {strategy.questions.length > 0 && <div className="space-y-3">
          <h3 className="font-medium">Requirement questions</h3>
          {strategy.questions.map((question, index) => <label key={index} className="block space-y-1">
            <span>{index + 1}. {question}</span>
            {waiting && <Textarea rows={2} maxLength={500} disabled={submitted} placeholder="Optional clarification. Do not include secrets." value={answers[index]} onChange={event => {
              const text = event.target.value;
              setAnswers(previous => previous.map((answer, i) => i === index ? text : answer));
            }} />}
          </label>)}
          {strategy.answers && <p className="whitespace-pre-wrap rounded-md bg-muted p-3">Owner answers{`\n${strategy.answers}`}</p>}
        </div>}
        {strategy.exclusions.length > 0 && <div><h3 className="font-medium">Outside this plan</h3><ul className="list-disc pl-5">{strategy.exclusions.map(value => <li key={value}>{value}</li>)}</ul></div>}
        <p className="text-xs text-muted-foreground">Risk = impact × likelihood, each rated 1–3. Scores of 6 or more are high priority. These are estimates, not measured probabilities.</p>
        {run.workers?.filter(worker => !worker.verification).map(worker => <section key={worker.id} className="space-y-2">
          <h3 className="font-semibold">{worker.name} · {worker.testCases.length} checks</h3>
          <p className="text-xs text-muted-foreground">{worker.scope}</p>
          <ul className="divide-y rounded-md border">{worker.testCases.map(test => {
            const qa = test.qa;
            return <li key={test.id} className="space-y-1 p-3">
              <p className="font-medium">{test.title}</p>
              {qa && <>
                <div className="flex flex-wrap gap-2"><Badge variant={qa.impact * qa.likelihood >= 6 ? "destructive" : "secondary"}>Risk {qa.impact} × {qa.likelihood} = {qa.impact * qa.likelihood}</Badge><Badge variant="outline">{qa.technique}</Badge>{qa.requirementIds.map(id => <Badge key={id} variant="outline">{id}</Badge>)}</div>
                <p>{qa.risk}</p><p className="text-muted-foreground">How to verify: {qa.oracle}</p>
              </>}
            </li>;
          })}</ul>
        </section>)}
      </details>}
      {waiting && <div className="space-y-3 border-t pt-3">
        <p className="text-xs text-muted-foreground">Blank answers remain open. Agents can investigate related observations within scope and recheck findings in a fresh browser within the worker limit.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button disabled={submitted} onClick={approve}>{submitted ? "Approval sent…" : "Approve and start testing"}</Button>
      </div>}
      {!active && <ReviewedLessons run={run} />}
    </DialogContent>
  </Dialog>;
}
