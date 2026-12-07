"use client";

import type { ComponentProps, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { LogoMark } from "@/app/qascade/components/ui/Logo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Shared frame for the sign-in, sign-up and password pages (shadcn/ui Card). */
export function AuthFrame({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="w-full max-w-sm">
      <div className="mb-6 flex flex-col items-center text-center">
        <LogoMark className="size-12 drop-shadow-sm" />
        <div className="mt-3 text-sm font-semibold tracking-[0.12em]">QASCADE</div>
        <div className="text-xs text-muted-foreground">Browser testing workspace · private beta</div>
      </div>
      <Card className="shadow-md">
        <CardHeader>
          <CardTitle className="text-xl">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
        {footer && <CardFooter className="justify-center border-t text-sm text-muted-foreground">{footer}</CardFooter>}
      </Card>
      <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground">Only test sites you are authorized to test. Runs use real browser sessions and may capture page content.</p>
    </div>
  );
}

export function IconField({ id, label, icon: Icon, extra, ...input }: { id: string; label: string; icon: LucideIcon; extra?: ReactNode } & ComponentProps<"input">) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between"><Label htmlFor={id}>{label}</Label>{extra}</div>
      <div className="relative">
        <Icon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id={id} className="pl-9" {...input} />
      </div>
    </div>
  );
}

export function FormMessage({ tone, children }: { tone: "error" | "success" | "info"; children: ReactNode }) {
  const Icon = tone === "success" ? CheckCircle2 : AlertCircle;
  return (
    <Alert variant={tone === "error" ? "destructive" : "default"} role={tone === "error" ? "alert" : "status"} className={tone === "success" ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-800 dark:text-emerald-300" : tone === "info" ? "border-amber-500/30 bg-amber-500/5 text-amber-800 dark:text-amber-300" : undefined}>
      <Icon />
      <AlertDescription className="text-inherit">{children}</AlertDescription>
    </Alert>
  );
}
