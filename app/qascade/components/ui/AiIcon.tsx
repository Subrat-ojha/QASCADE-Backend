"use client";

import clsx from 'clsx';
import type { LucideIcon, LucideProps } from 'lucide-react';
import { forwardRef, type CSSProperties } from 'react';

// Keep the supplied mark's geometry, with the QASCADE teal palette.
const LIGHT = ['#0f766e', '#107d72', '#138477', '#168b7b', '#199280'];
const DARK = ['#5eead4', '#6cebd7', '#79edda', '#86eedd', '#93f0e0'];

const AiMark = forwardRef<SVGSVGElement, LucideProps>(function AiIcon({ className }, ref) {
  return (
    <svg ref={ref} viewBox="0 0 24 24" aria-hidden className={clsx('ai-mark', className?.replace(/(^|\s)(\S+:)?text-[\w-]+/g, ' '))}>
      {Array.from({ length: 9 }, (_, d) => {
        const col = d % 3;
        const row = Math.floor(d / 3);
        const diag = col + row;
        return (
          <rect
            key={d}
            x={2 + col * 7.5}
            y={2 + row * 7.5}
            width={5}
            height={5}
            rx={1.3}
            style={{ '--ai-dot': LIGHT[diag], '--ai-dot-dark': DARK[diag], animationDelay: `${diag * 0.12}s` } as CSSProperties}
          />
        );
      })}
    </svg>
  );
});

export const AiIcon = AiMark as unknown as LucideIcon;
