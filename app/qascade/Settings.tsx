"use client";

import clsx from "clsx";
import { useRouter, useSearchParams } from "next/navigation";
import { FolderOpen, Monitor, Moon, Palette, RefreshCw, Server, Sun } from "lucide-react";
import { useAppearance } from "./appearance";
import { useWorkspace } from "./data";
import { Badge } from "./components/ui/Badge";
import { Button } from "./components/ui/Button";
import { Card, CardHeader, EmptyState, KeyValue, PageHeader } from "./components/ui/Primitives";
import { ErrorState, LoadingState } from "./components/ui/Feedback";


const sections = [
  { key: "appearance", label: "Appearance", icon: Palette },
  { key: "runtime", label: "Testing runtime", icon: Server },
  { key: "fixtures", label: "Test fixtures", icon: FolderOpen },
] as const;

export default function Settings() {
  const params = useSearchParams();
  const router = useRouter();
  const { theme, setTheme } = useAppearance();
  const { runtime, runtimeError, refresh } = useWorkspace();
  const section = sections.some((item) => item.key === params.get("tab")) ? params.get("tab") : "appearance";
  return (
    <>
      <PageHeader title="Settings" description="Browser preferences and truthful information about the connected testing runtime." eyebrow={<span className="text-xs text-ink-400">QASCADE / Workspace</span>} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Settings sections" className="space-y-0.5 self-start lg:sticky lg:top-0">
          {sections.map((item) => <button key={item.key} onClick={() => router.replace(`/settings?tab=${item.key}`, { scroll: false })} aria-current={section === item.key ? "page" : undefined} className={clsx("flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px]", section === item.key ? "border bg-white font-medium text-ink-900 shadow-card" : "text-ink-500 hover:bg-ink-900/[0.03] hover:text-ink-900")}><item.icon className="size-4 shrink-0" />{item.label}</button>)}
        </nav>
        <div className="min-w-0 space-y-4">
          {section === "appearance" && <>
            <Card>
              <CardHeader title="Workspace appearance" icon={Palette} sub="Applies immediately" />
              <div className="p-4">
                <p className="mb-4 text-xs leading-relaxed text-ink-500">Keep the same workspace layout in light or dark mode. This preference is stored in this browser, not in a fictional user account.</p>
                <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2"><legend className="sr-only">Color theme</legend>
                  {(["light", "dark"] as const).map((value) => <label key={value} className={clsx("cursor-pointer rounded-lg border p-3 transition-colors", theme === value ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500/20" : "hover:border-brand-300")}>
                    <div className={clsx("mb-3 flex h-24 overflow-hidden rounded-md border", value === "light" ? "bg-[#f4f7f6]" : "bg-[#101919]")} aria-hidden="true"><div className="w-10 bg-[#10272b] p-2"><div className="mb-2 h-2 rounded bg-[#79d0b7]" /><div className="mb-1 h-1 rounded bg-[#3a6267]" /><div className="mb-1 h-1 rounded bg-[#3a6267]" /><div className="h-1 rounded bg-[#3a6267]" /></div><div className="flex-1 p-2"><div className={clsx("mb-2 h-3 rounded", value === "light" ? "bg-[#ffffff]" : "bg-[#172222]")} /><div className="grid grid-cols-2 gap-2"><div className={clsx("h-12 rounded", value === "light" ? "bg-[#ffffff]" : "bg-[#172222]")} /><div className={clsx("h-12 rounded", value === "light" ? "bg-[#ffffff]" : "bg-[#172222]")} /></div></div></div>
                    <div className="flex items-center gap-2"><input type="radio" name="appearance" value={value} checked={theme === value} onChange={() => setTheme(value)} className="accent-brand-600" />{value === "light" ? <Sun className="size-4 text-ink-500" /> : <Moon className="size-4 text-ink-500" />}<span className="text-[13px] font-medium capitalize">{value}</span></div>
                  </label>)}
                </fieldset>
              </div>
            </Card>
            <Card><CardHeader title="What this workspace does" icon={Monitor} /><div className="space-y-3 p-4 text-[13px] leading-relaxed text-ink-600"><p>Launch a testing brief, follow real browser workers, inspect recorded case outcomes, and review reported findings with their source artifacts.</p><p>A completed run is not an all-pass verdict. Findings can overlap, and recorded evidence does not by itself establish independent reproduction.</p><p>QASCADE currently uses a local, single-user backend. There are no simulated projects, subscriptions, saved regression suites, or external integration controls.</p></div></Card>
          </>}
          {section !== "appearance" && runtimeError && <ErrorState message={runtimeError} onRetry={() => void refresh()} />}
          {section !== "appearance" && !runtime && !runtimeError && <LoadingState label="Reading runtime configuration…" />}
          {section === "runtime" && runtime && <>
            <Card><CardHeader title="Connected runtime" icon={Server} actions={<Button size="xs" icon={RefreshCw} onClick={() => void refresh()}>Refresh</Button>} /><dl className="grid grid-cols-1 gap-5 p-4 sm:grid-cols-2"><KeyValue label="Browser engine">{runtime.browser}</KeyValue><KeyValue label="Storage">Postgres metadata + server artifacts</KeyValue><KeyValue label="Provider credential"><Badge tone={runtime.configured ? "green" : "amber"}>{runtime.configured ? "API key configured" : "API key missing"}</Badge></KeyValue><KeyValue label="Model screenshot input">{runtime.vision ? "Enabled" : "Disabled"}</KeyValue></dl><p className="border-t px-4 py-3 text-xs leading-relaxed text-ink-500">Configured means a key is present; it is not a provider-health check. Model requests are checked when a run starts. Credentials remain on the server.</p></Card>
          </>}
{section === "fixtures" && <Card><CardHeader title="Run fixtures" icon={FolderOpen} /><div className="border-b px-4 py-3 text-xs leading-relaxed text-ink-500">Fixtures are uploaded with a run from the new-run composer and are available only to that run&apos;s workers. DOCX, PDF, TXT, JSON, CSV, MD and HTML contents can be inspected. Missing or unreadable files block only the affected assertions.</div><EmptyState icon={FolderOpen} title="No global fixture folder" body="Attach the files a specific run needs in the composer. Runs never share a server-wide fixture folder." /></Card>}
        </div>
      </div>
    </>
  );
}
