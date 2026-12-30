"use client";

import { useEffect, useRef, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { SuiteCaseResult, SuiteExecution, SuiteExecutionSummary } from "@/lib/suite-types";
import { useRegressionExecution } from "./data";
import { artifactUrl, formatDate } from "./format";

function checkpoint(test?: SuiteCaseResult) {
  if (test?.evidence.length !== 1 || (test.status !== "passed" && test.status !== "failed")) return;
  const { workerId, visualCheckpoint } = test.evidence[0];
  if (visualCheckpoint) return artifactUrl(workerId, visualCheckpoint);
}

export default function VisualRegression({ execution, history }: { execution: SuiteExecution; history: SuiteExecutionSummary[] }) {
  const candidates = history.filter(run => run.status === "complete" && run.createdAt < execution.createdAt &&
    run.suiteId === execution.suiteId && run.suiteRevision === execution.suiteRevision && run.targetUrl === execution.targetUrl);
  const [selection, setSelection] = useState<string>();
  const baseline = candidates.find(run => run.id === selection) ?? candidates.find(run => run.result === "passed") ?? candidates[0];
  const cases = execution.result?.cases.filter(test => checkpoint(test)) ?? [];
  const [caseId, setCaseId] = useState<string>();
  const current = cases.find(test => test.id === caseId) ?? cases[0];
  const resource = useRegressionExecution(execution.suiteId, current ? baseline?.id ?? null : null);
  const before = checkpoint(resource.data?.execution.result?.cases.find(test => test.id === current?.id));
  const after = checkpoint(current);
  return <section className="space-y-3 rounded-lg border p-4 text-sm">
    <h3 className="font-semibold">Visual regression</h3>
    {!after ? <p>No viewport checkpoints available. Run the suite to capture passed and failed assertions.</p> : <>
      <p className="text-xs text-muted-foreground">Compare final viewports for the same target and revision. Form fields are masked. Dynamic content can change; visual differences do not change the functional verdict.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <Select value={current.id} onValueChange={setCaseId}>
          <SelectTrigger aria-label="Visual checkpoint" className="w-full min-w-0"><SelectValue /></SelectTrigger>
          <SelectContent>{cases.map(test => <SelectItem key={test.id} value={test.id}>{test.title} · {test.id}</SelectItem>)}</SelectContent>
        </Select>
        {baseline && <Select value={baseline.id} onValueChange={setSelection}>
          <SelectTrigger aria-label="Baseline execution" className="w-full min-w-0"><SelectValue /></SelectTrigger>
          <SelectContent>{candidates.map(run => <SelectItem key={run.id} value={run.id}>Baseline: {formatDate(run.createdAt)} · {run.result} · {run.id.slice(0, 8)}</SelectItem>)}</SelectContent>
        </Select>}
      </div>
      {!baseline ? <p>No earlier execution for this target and revision in recent history. Run it again to compare.</p>
        : resource.error ? <p role="alert">{resource.error}</p> : resource.loading ? <p>Loading baseline…</p>
        : !before ? <p>No matching checkpoint in this baseline. Choose another execution.</p> : null}
      {before && !resource.error ? <Comparison key={`${before}:${after}`} before={before} after={after} />
        : <a className="text-primary underline" href={after} target="_blank" rel="noreferrer">View current checkpoint</a>}
    </>}
  </section>;
}

function Comparison({ before, after }: { before: string; after: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const original = useRef<HTMLImageElement>(null);
  const current = useRef<HTMLImageElement>(null);
  const [status, setStatus] = useState("Comparing…");
  useEffect(() => {
    const baseline = original.current!, image = current.current!, diff = canvas.current!;
    let cancelled = false;
    Promise.all([baseline.decode(), image.decode()]).then(() => {
      if (cancelled) return;
      const { naturalWidth: width, naturalHeight: height } = image;
      if (baseline.naturalWidth !== width || baseline.naturalHeight !== height) {
        setStatus(`Viewport changed: ${baseline.naturalWidth} × ${baseline.naturalHeight} → ${width} × ${height}. Pixel comparison unavailable.`);
        return;
      }
      diff.width = width;
      diff.height = height;
      const ctx = diff.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(baseline, 0, 0);
      const previous = ctx.getImageData(0, 0, width, height).data;
      ctx.drawImage(image, 0, 0);
      const frame = ctx.getImageData(0, 0, width, height);
      const pixels = frame.data;
      let changed = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        // Ignore small JPEG compression differences in each RGB channel.
        if (Math.abs(previous[i] - pixels[i]) > 16 || Math.abs(previous[i + 1] - pixels[i + 1]) > 16 || Math.abs(previous[i + 2] - pixels[i + 2]) > 16) {
          changed++;
          pixels[i] = 255; pixels[i + 1] = 0; pixels[i + 2] = 70;
        } else pixels[i + 3] = 55;
      }
      ctx.putImageData(frame, 0, 0);
      diff.hidden = !changed;
      setStatus(changed ? `${changed.toLocaleString()} changed pixels (${(100 * changed / (width * height)).toLocaleString(undefined, { maximumFractionDigits: 4 })}%) · highlighted in red` : "No visual changes above tolerance");
    }).catch(() => {
      if (!cancelled) setStatus("Could not compare screenshots. Check that both artifacts are available.");
    });
    return () => { cancelled = true; };
  }, []);
  return <div className="space-y-3">
    <div className="grid gap-3 md:grid-cols-2">{([["Baseline", before, original], ["Current", after, current]] as const).map(([label, url, ref]) =>
      <a key={label} href={url} target="_blank" rel="noreferrer" className="text-xs font-medium">{label}<img ref={ref} src={url} alt={`${label} viewport`} className="mt-1 w-full rounded border" /></a>
    )}</div>
    <p role="status" className="font-medium">{status}</p>
    <canvas hidden ref={canvas} aria-label="Changed pixels" className="w-full rounded border" />
  </div>;
}
