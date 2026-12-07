"use client";

import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** Right-hand side panel on shadcn/ui Sheet. `width` accepts a Tailwind width such as `w-[720px]`. */
export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = "w-[560px]",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  const max = width.match(/^w-\[(.+)\]$/)?.[1];
  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-none" style={max ? { maxWidth: `min(100vw, ${max})` } : undefined}>
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="truncate">{title}</SheetTitle>
          {subtitle ? <SheetDescription asChild><div>{subtitle}</div></SheetDescription> : <SheetDescription className="sr-only">Details</SheetDescription>}
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && <SheetFooter className="flex-row justify-end border-t bg-muted/40">{footer}</SheetFooter>}
      </SheetContent>
    </Sheet>
  );
}
