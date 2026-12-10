"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Check, FolderOpen, Monitor, Moon, Palette, Plug, RefreshCw, Server, Sun } from "lucide-react";
import { cn } from "cn";
import { useAppearance } from "./appearance";
import { useWorkspace } from "./data";
import { Badge } from "./components/ui/Badge";
import { EmptyState, KeyValue, PageHeader } from "./components/ui/Primitives";
import { ErrorState } from "./components/ui/Feedback";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import Integrations from "./Integrations";

const sections = [
  { key: "appearance", label: "Appearance", icon: Palette },
  { key: "integrations", label: "Integrations", icon: Plug },
  { key: "runtime", label: "Testing runtime", icon: Server },
  { key: "fixtures", label: "Test fixtures", icon: FolderOpen },
] as const;

function ThemePreview({ dark }: { dark: boolean }) {
  const panel = dark ? "bg-neutral-800" : "bg-white";
  const line = dark ? "bg-neutral-700" : "bg-neutral-200";
  return (
    <div className={cn("flex h-28 overflow-hidden rounded-md border", dark ? "bg-neutral-900" : "bg-neutral-50")} aria-hidden="true">
      <div className={cn("w-12 space-y-1.5 border-r p-2", dark ? "border-neutral-800 bg-neutral-900" : "border-neutral-200 bg-neutral-100")}>
        <div className="h-2 w-6 rounded bg-blue-500" />
        <div className={cn("h-1.5 rounded", line)} /><div className={cn("h-1.5 rounded", line)} /><div className={cn("h-1.5 rounded", line)} />
      </div>
      <div className="flex-1 space-y-2 p-2">
        <div className={cn("h-3 rounded", panel)} />
        <div className="grid grid-cols-2 gap-2"><div className={cn("h-14 rounded", panel)} /><div className={cn("h-14 rounded", panel)} /></div>
      </div>
    </div>
  );
}

export default function Settings() {
  const params = useSearchParams();
  const router = useRouter();
  const { theme, setTheme } = useAppearance();
  const { runtime, runtimeError, refresh } = useWorkspace();
  const section = sections.some((item) => item.key === params.get("tab")) ? params.get("tab") : "appearance";
  return (
    <>
      <PageHeader title="Settings" description="Personal preferences, integrations and the connected testing runtime." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Settings sections" className="flex gap-1 self-start overflow-x-auto lg:sticky lg:top-0 lg:flex-col">
          {sections.map((item) => (
            <Button key={item.key} variant="ghost" onClick={() => router.replace(`/settings?tab=${item.key}`, { scroll: false })} aria-current={section === item.key ? "page" : undefined} className={cn("justify-start gap-2.5 font-normal text-muted-foreground", section === item.key && "bg-accent font-medium text-foreground")}>
              <item.icon />{item.label}
            </Button>
          ))}
        </nav>
        <div className="min-w-0 max-w-3xl space-y-4">
          {section === "integrations" && <Integrations />}
          {section === "appearance" && <>
            <Card>
              <CardHeader><CardTitle>Theme</CardTitle><CardDescription>Applies immediately and is stored in this browser.</CardDescription></CardHeader>
              <CardContent>
                <div role="radiogroup" aria-label="Color theme" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {(["light", "dark"] as const).map((value) => {
                    const selected = theme === value;
                    return (
                      <button key={value} type="button" role="radio" aria-checked={selected} onClick={(event) => setTheme(value, event.currentTarget)} className={cn("rounded-xl border p-3 text-left transition-all outline-none hover:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring/50", selected && "border-primary ring-[3px] ring-primary/20")}>
                        <ThemePreview dark={value === "dark"} />
                        <div className="mt-3 flex items-center gap-2">
                          {value === "light" ? <Sun className="size-4 text-muted-foreground" /> : <Moon className="size-4 text-muted-foreground" />}
                          <span className="text-sm font-medium capitalize">{value}</span>
                          <span className={cn("ml-auto flex size-5 items-center justify-center rounded-full border", selected && "border-primary bg-primary text-primary-foreground")}>{selected && <Check className="size-3" />}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><Monitor className="size-4 text-muted-foreground" />What this workspace does</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>Start a testing brief, watch agents work in real browsers, review recorded case outcomes and check reported findings against their evidence.</p>
                <p>A completed run is not an all-pass verdict. Findings can overlap, and recorded evidence does not by itself prove independent reproduction.</p>
                <p>Each account owns its runs and saved regression suites. Suite definitions are versioned separately from recorded outcomes; scheduled and CI reruns use the same browser worker and safety limits.</p>
              </CardContent>
            </Card>
          </>}
          {(section === "runtime" || section === "fixtures") && runtimeError && <ErrorState message={runtimeError} onRetry={() => void refresh()} />}
          {section === "runtime" && !runtime && !runtimeError && <Skeleton className="h-56 rounded-xl" />}
          {section === "runtime" && runtime && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Server className="size-4 text-muted-foreground" />Connected runtime</CardTitle>
                <CardDescription>Read from the server configuration.</CardDescription>
                <CardAction><Button variant="outline" size="sm" onClick={() => void refresh()}><RefreshCw />Refresh</Button></CardAction>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <KeyValue label="Browser engine">{runtime.browser}</KeyValue>
                  <KeyValue label="Storage">Postgres metadata + server artifacts</KeyValue>
                  <KeyValue label="Model provider key"><Badge tone={runtime.configured ? "green" : "amber"} dot>{runtime.configured ? "Configured" : "Missing"}</Badge></KeyValue>
                  <KeyValue label="Screenshots sent to the model">{runtime.vision ? "Enabled" : "Disabled"}</KeyValue>
                </dl>
              </CardContent>
              <CardFooter className="border-t text-xs leading-relaxed text-muted-foreground">Configured means a key is present; it is not a provider health check. Model requests are checked when a run starts. Credentials stay on the server.</CardFooter>
            </Card>
          )}
          {section === "fixtures" && (
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><FolderOpen className="size-4 text-muted-foreground" />Run fixtures</CardTitle><CardDescription>Fixtures are attached per run from the New test run composer and are available only to that run&apos;s agents. DOCX, PDF, TXT, JSON, CSV, MD and HTML contents can be read. Missing or unreadable files block only the affected checks.</CardDescription></CardHeader>
              <CardContent><EmptyState icon={FolderOpen} title="No shared fixture folder" body="Attach the files a run needs in the composer. Runs never share a server-wide fixture folder." /></CardContent>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
