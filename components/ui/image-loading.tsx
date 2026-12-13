"use client";

import { cn } from "cn";

// A bounded, deterministic grid keeps server and client markup identical.
const cells = Array.from({ length: 200 }, (_, index) => index);

export default function ImageLoader({
  label = "Preparing the bug-only reproduction clip…",
  description = "The video will appear as soon as it is ready.",
  className,
}: {
  label?: string;
  description?: string;
  className?: string;
}) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={cn("relative isolate flex aspect-video max-h-[48vh] min-h-48 w-full items-center justify-center overflow-hidden rounded-lg border bg-muted/40 p-4", className)}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-[repeat(20,minmax(0,1fr))] grid-rows-10 gap-2 p-3">
        {cells.map((cell) => (
          <span key={cell} className="rounded-sm bg-primary/30 opacity-30 motion-safe:animate-[replay-cell-blink_1.8s_ease-in-out_infinite]" style={{ animationDelay: `${-((cell * 7) % 19) * 100}ms` }} />
        ))}
      </div>
      <div className="relative w-full min-w-0 max-w-sm rounded-xl border bg-background/95 px-5 py-4 text-center break-words shadow-sm">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}
