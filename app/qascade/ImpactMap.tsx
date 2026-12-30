"use client";

import { useMemo, useState } from "react";
import { MarkerType, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DependencyImpact } from "@/lib/impact-types";
import "@xyflow/react/dist/style.css";

function DependencyPath({ files }: { files: string[] }) {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  files.forEach((file, index) => {
    const id = String(index);
    const slash = file.lastIndexOf("/");
    nodes.push({
      id,
      type: index === 0 ? "input" : index === files.length - 1 ? "output" : "default",
      position: { x: 4, y: 12 + index * 96 },
      style: {
        width: 240, height: 64, padding: "6px 10px", textAlign: "left",
        background: "var(--card)", color: "var(--card-foreground)",
        borderColor: index ? "var(--border)" : "var(--primary)",
      },
      data: {
        label: <div title={file} className="text-xs leading-4">
          <span className={index ? "text-muted-foreground" : "font-medium text-primary"}>{index ? "Affected" : "Changed"}</span>
          <div className="truncate font-mono font-medium">{file.slice(slash + 1)}</div>
          <div className="truncate font-mono text-muted-foreground">{slash < 0 ? "Repository root" : file.slice(0, slash)}</div>
        </div>,
      },
    });
    if (index) edges.push({
      id, source: String(index - 1), target: id, type: "straight",
      style: { stroke: "var(--muted-foreground)" },
      markerEnd: { type: MarkerType.ArrowClosed, color: "var(--muted-foreground)" },
    });
  });

  return (
    <div className="max-h-80 overflow-auto rounded-md border bg-muted/30" role="region" aria-label="Dependency chain, changed file first" tabIndex={0}>
      <div className="mx-auto w-[248px]" style={{ height: files.length * 96 + 8 }}>
        <ReactFlow nodes={nodes} edges={edges} nodesDraggable={false} nodesConnectable={false}
          elementsSelectable={false} nodesFocusable={false} edgesFocusable={false}
          panOnDrag={false} zoomOnScroll={false} zoomOnPinch={false} zoomOnDoubleClick={false}
          preventScrolling={false} />
      </div>
    </div>
  );
}

export default function ImpactMap({ graph }: { graph: DependencyImpact }) {
  const { changedFiles, affectedFiles, warnings } = graph;
  const [selection, setSelection] = useState(0);
  // Each recorded chain already includes both endpoints. Keep isolated changes reachable too.
  const isolated = useMemo(() => {
    const roots = new Set(affectedFiles.map(file => file.via[0]));
    return changedFiles.filter(file => !roots.has(file));
  }, [affectedFiles, changedFiles]);
  const count = affectedFiles.length + isolated.length;
  const index = Math.min(selection, count - 1);
  const files = count ? affectedFiles[index]?.via ?? [isolated[index - affectedFiles.length]] : null;

  return (
    <div className="min-w-0 space-y-2 text-xs">
      <p className="text-muted-foreground">Static JS/TS imports only. Arrows point to consumers. Computed imports and runtime behavior may be missed. This is not test coverage.</p>
      {!files ? <p>No dependency paths or changed files recorded.</p> : <>
        <div className="flex items-center gap-2">
          <span className="shrink-0 font-medium tabular-nums" aria-live="polite">Path {index + 1} of {count}</span>
          {count > 1 && <>
            <input type="range" min={1} max={count} value={index + 1} aria-label="Dependency path" className="min-w-0 flex-1 accent-primary" onChange={event => setSelection(event.currentTarget.valueAsNumber - 1)} />
            <Button type="button" variant="outline" size="icon-sm" aria-label="Previous path" disabled={index === 0} onClick={() => setSelection(index - 1)}><ChevronLeft /></Button>
            <Button type="button" variant="outline" size="icon-sm" aria-label="Next path" disabled={index === count - 1} onClick={() => setSelection(index + 1)}><ChevronRight /></Button>
          </>}
        </div>
        <DependencyPath key={index} files={files} />
        {files.length === 1 && <p className="text-muted-foreground">No consumer path recorded for this change.</p>}
        <details>
          <summary className="cursor-pointer font-medium">Full file paths ({files.length})</summary>
          <ol key={index} className="mt-2 max-h-48 list-decimal space-y-1 overflow-auto pl-6 font-mono [overflow-wrap:anywhere]">
            {files.map((file, i) => <li key={file}>{i ? "Affected" : "Changed"}: {file}</li>)}
          </ol>
        </details>
      </>}
      {warnings.length > 0 && <details>
        <summary className="cursor-pointer font-medium">Analysis limits ({warnings.length})</summary>
        <ul className="mt-2 max-h-48 list-disc space-y-1 overflow-auto pl-5 text-muted-foreground [overflow-wrap:anywhere]">
          {warnings.map((warning, i) => <li key={i}>{warning}</li>)}
        </ul>
      </details>}
    </div>
  );
}
