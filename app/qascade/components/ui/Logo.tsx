import { cn } from "cn";

export function LogoMark({ className = "size-7" }: { className?: string }) {
  return <svg viewBox="0 0 240 160" aria-hidden="true" className={cn("inline-block shrink-0 text-[#0b2864] dark:text-[#bdd5ff]", className)}><use href="/qascade-mark.svg#qascade-mark" /></svg>;
}

export function LogoWordmark({ className }: { className?: string }) {
  return <span className={cn("inline-flex items-center gap-2", className)} role="img" aria-label="Qascade">
    <LogoMark className="h-9 w-12" />
    <span aria-hidden="true" className="text-2xl font-semibold tracking-[-0.04em] text-[#0b2864] dark:text-[#bdd5ff]">Qascade</span>
  </span>;
}
