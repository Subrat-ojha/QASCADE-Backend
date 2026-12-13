"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls } from "framer-motion";
import { Loader2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";

const query = "(prefers-reduced-motion: reduce)";
function subscribe(onChange: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const FLIGHT = 0.45;
const FLIGHT_EASE = [0.45, -0.25, 0.8, 0.4] as const;
const SWAP = { type: "spring", duration: 0.3, bounce: 0 } as const;
const P1 = { x: 36, y: 0 };
const P2 = { x: 84, y: -52 };
const along = (t: number) => ({
  x: 2 * (1 - t) * t * P1.x + t * t * P2.x,
  y: 2 * (1 - t) * t * P1.y + t * t * P2.y,
});
const heading = (t: number) => Math.atan2(
  2 * (1 - t) * P1.y + 2 * t * (P2.y - P1.y),
  2 * (1 - t) * P1.x + 2 * t * (P2.x - P1.x),
) * 180 / Math.PI;

export function SendButton({
  status = "idle", disabled = false, onSend, label = "Send", sentLabel = "Sent",
  variant = "solid", iconOnly = false, type = "button", className,
}: {
  status?: "idle" | "sending" | "sent";
  disabled?: boolean;
  onSend?: () => void;
  label?: string;
  sentLabel?: string;
  variant?: "solid" | "subtle";
  iconOnly?: boolean;
  type?: "button" | "submit";
  className?: string;
}) {
  // Match server HTML during hydration before reading the browser preference.
  const reduceMotion = useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
  const flight = useRef<AnimationPlaybackControls | undefined>(undefined);
  const t = useMotionValue(0);
  const x = useTransform(t, (value) => along(value).x);
  const y = useTransform(t, (value) => along(value).y);
  const rotate = useTransform(t, heading);
  const scale = useTransform(t, [0, 1], [1, 0.75]);
  const opacity = useTransform(t, [0.55, 1], [1, 0]);
  const sending = status === "sending";
  const sent = status === "sent";

  useEffect(() => {
    flight.current?.stop();
    if (status === "idle" || status === "sending") t.jump(0);
    if (status === "sending" && !reduceMotion) {
      flight.current = animate(t, 1, { duration: FLIGHT, ease: FLIGHT_EASE });
    }
    return () => flight.current?.stop();
  }, [status, reduceMotion, t]);

  return <>
    <Button
      type={type}
      size={iconOnly ? "icon" : "default"}
      aria-label={label}
      aria-busy={sending || undefined}
      disabled={disabled || status !== "idle"}
      onClick={onSend}
      className={cn(
        "relative h-11 touch-manipulation gap-2 rounded-full text-[15px] transition-[scale,background-color,opacity] duration-150 active:scale-[0.96] motion-reduce:transition-[background-color,opacity]",
        variant === "solid" ? "bg-foreground text-background hover:bg-foreground/90" : "bg-muted text-foreground shadow-sm hover:bg-accent",
        iconOnly ? "w-11" : "pr-5 pl-4",
        status !== "idle" && "disabled:opacity-100",
        className,
      )}
    >
      <span aria-hidden="true" className={cn("grid", iconOnly && "translate-x-px")}>
        <motion.span className="col-start-1 row-start-1 flex" initial={false}
          animate={sent || (sending && reduceMotion) ? { scale: reduceMotion ? 1 : 0.25, opacity: 0 } : { scale: 1, opacity: 1 }} transition={reduceMotion ? { duration: 0 } : SWAP}>
          <motion.svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" style={{ x, y, rotate, scale, opacity }}>
            <path d="M3.75 4.25 20.25 12 3.75 19.75 6.5 12Z" />
            <path d="M6.5 12h5.25" />
          </motion.svg>
        </motion.span>
        <motion.span className="col-start-1 row-start-1 flex" initial={false} animate={{ opacity: sending ? 1 : 0 }} transition={{ duration: reduceMotion ? 0 : 0.15, delay: sending && !reduceMotion ? FLIGHT : 0 }}>
          <Loader2 className="size-5 motion-safe:animate-spin" />
        </motion.span>
        <motion.svg viewBox="0 0 24 24" className="col-start-1 row-start-1 size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" initial={false}
          animate={sent ? { x: 0, opacity: 1, filter: "blur(0px)" } : { x: reduceMotion ? 0 : -8, opacity: 0, filter: reduceMotion ? "blur(0px)" : "blur(4px)" }}
          transition={reduceMotion ? { duration: 0 } : sent ? SWAP : { duration: 0.12 }}>
          <path d="m5 12.5 4.5 4.5L19 7" />
        </motion.svg>
      </span>
      {!iconOnly && <span aria-hidden="true" className="grid">
        <Word visible={status === "idle"}>{label}</Word>
        <Word visible={sending}>Sending…</Word>
        <Word visible={sent}>{sentLabel}</Word>
      </span>}
    </Button>
    <span className="sr-only" role="status" aria-live="polite">{sent ? sentLabel : sending ? "Sending request" : ""}</span>
  </>;
}

function Word({ visible, children }: { visible: boolean; children: ReactNode }) {
  return <span className={cn(
    "col-start-1 row-start-1 transition-[opacity,filter,translate] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-[opacity]",
    visible ? "translate-x-0 opacity-100 blur-[0px] duration-200" : "-translate-x-1 opacity-0 blur-[4px] duration-100 motion-reduce:translate-x-0 motion-reduce:blur-[0px]",
  )}>{children}</span>;
}
