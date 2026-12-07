"use client";

import { Suspense } from "react";

import clsx from "clsx";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, Check, ChevronRight, ChevronsLeft, ChevronsRight, CircleHelp, Compass, Globe, GitCompareArrows, LayoutDashboard, Menu, Moon, PlayCircle, Plus, RefreshCw, Search, SearchCode, Settings, ShieldCheck, Sparkles, Sun, Workflow, X, type LucideIcon } from "lucide-react";
import { useWorkspace } from "./data";
import { useAppearance } from "./appearance";
import { useAuth } from "./auth";
import { relativeTime, runHref, runTitle } from "./format";
import { AiIcon } from "./components/ui/AiIcon";
import { Button, IconButton } from "./components/ui/Button";
import { Badge } from "./components/ui/Badge";
import { Modal } from "./components/ui/Overlay";

type NavItem = { href?: string; label: string; hint: string; icon: LucideIcon; count?: number; planned?: boolean };
export function AppShell({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-ink-500">Loading QASCADE workspace…</div>}><ShellInner>{children}</ShellInner></Suspense>;
}

function ShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { sessions, runtime, error, runtimeError, refresh } = useWorkspace();
  const { theme, setTheme } = useAppearance();
  const { user, loading: authLoading, signOut } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const compact = collapsed && !mobileOpen;
  const active = sessions.filter((run) => run.status === "running");
  const live = active[0];
  const fullBleed = pathname === "/exploration/live" || pathname === "/exploration";
  const focusedComposer = pathname === "/exploration";

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1100px)");
    const apply = () => setCollapsed(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  useEffect(() => {
    setMobileOpen(false);
    document.getElementById("main-scroll")?.scrollTo({ top: 0 });
  }, [pathname]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((open) => !open);
      }
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  if (pathname.startsWith("/auth")) {
    return <div className="flex min-h-full items-center justify-center bg-canvas p-6">{children}</div>;
  }

  const sections: { title: string; items: NavItem[] }[] = [
    { title: "Workspace", items: [
      { href: "/overview", label: "Overview", hint: "Activity from real runs", icon: LayoutDashboard },
      { href: "/exploration", label: "New test run", hint: "URL and brief; QASCADE scopes the team", icon: Plus },
    ] },
    { title: "AI use cases", items: [
      { label: "Change Impact", hint: "Planned", icon: GitCompareArrows, planned: true },
      { label: "Defect Prevention", hint: "Planned", icon: ShieldCheck, planned: true },
      { label: "Scenario Discovery", hint: "Planned", icon: Compass, planned: true },
      { label: "Failure Investigation", hint: "Planned", icon: SearchCode, planned: true },
    ] },
    { title: "Testing workflow", items: [
      { label: "Regression Suite", hint: "Planned", icon: Workflow, planned: true },
    ] },
    { title: "Preferences", items: [
      { href: "/settings", label: "Settings", hint: "Appearance and runtime information", icon: Settings },
    ] },
  ];
  const commands = [
    { title: "Start a new test run", description: "Enter a URL and testing brief; QASCADE handles the team and run limits", href: "/exploration" },
  ];
  const needle = query.toLowerCase().trim();
  const matchingCommands = commands.filter((command) => `${command.title} ${command.description}`.toLowerCase().includes(needle));
  const matchingRuns = sessions.filter((run) => `${run.prompt} ${run.id}`.toLowerCase().includes(needle)).slice(0, 8);
  const navigate = (href: string) => { setSearchOpen(false); setMobileOpen(false); router.push(href); };

  return (
    <div className="qascade-shell h-full flex overflow-hidden">
      <a href="#main-scroll" className="skip-link">Skip to content</a>
      {mobileOpen && <button aria-label="Close navigation" className="sidebar-scrim" onClick={() => setMobileOpen(false)} />}
      {!focusedComposer && <aside aria-label="Main navigation" className={clsx("workspace-sidebar glass-dark light-tints flex flex-col shrink-0", compact && "is-compact", mobileOpen && "is-open")}>
        <Link href="/overview" className="flex h-14 shrink-0 items-center gap-2.5 border-b border-snow/10 px-4" aria-label="QASCADE overview">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-600"><AiIcon className="size-5" /></span>
          {!compact && <span className="min-w-0"><span className="block text-[14px] font-semibold tracking-[0.08em] text-snow">QASCADE</span><span className="block text-[10px] text-navy-300">Browser testing workspace</span></span>}
        </Link>
        <nav className="flex-1 overflow-y-auto scroll-dark px-2 py-4">
          {sections.map((section) => (
            <div key={section.title} className="mb-5">
              {!compact && <div className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-wider text-navy-400">{section.title}</div>}
              {section.items.map((item) => {
                const path = item.href?.split("?")[0];
                const selected = !!path && (pathname === path || (path === "/bugs" && pathname.startsWith("/bugs/")));
                const content = <>
                  <item.icon className={clsx("size-4 shrink-0", selected && "text-brand-200")} strokeWidth={1.8} />
                  {!compact && <><span className="min-w-0 flex-1"><span className="block text-[12px] font-medium">{item.label}</span><span className="mt-0.5 block truncate text-[10px] text-navy-400">{item.hint}</span></span>{item.count !== undefined && <span className="rounded bg-snow/10 px-1.5 text-[10px] font-semibold">{item.count}</span>}</>}
                </>;
                const className = clsx("sidebar-link mb-1 flex min-h-11 items-center gap-2.5 rounded-lg border px-2.5 py-2 transition-colors", selected ? "border-brand-400/35 bg-snow/[0.09] text-snow" : item.planned ? "border-transparent text-navy-300" : "border-transparent text-navy-300 hover:bg-snow/[0.05] hover:text-snow", compact && "justify-center px-1");
                return item.href ? (
                  <Link key={item.label} href={item.href} aria-current={selected ? "page" : undefined} aria-label={compact ? item.label : undefined} title={compact ? item.label : undefined} className={className}>{content}</Link>
                ) : (
                  <div key={item.label} aria-label={compact ? `${item.label}, planned` : undefined} title={compact ? `${item.label} — planned` : undefined} className={className}>{content}</div>
                );
              })}
            </div>
          ))}
        </nav>
        {live && !compact && pathname !== "/exploration/live" && <Link href={runHref(live.id)} className="mx-2 mb-3 rounded-lg border border-brand-500/25 bg-brand-500/10 p-3 text-snow"><span className="flex items-center gap-2 text-xs font-medium"><span className="size-1.5 animate-pulse rounded-full bg-brand-300" />Testing in progress<ArrowUpRight className="ml-auto size-3" /></span><span className="mt-1.5 block truncate text-[11px] text-navy-300">{runTitle(live.prompt)}</span><span className="mt-1 block text-[10px] text-navy-400">{live.activeWorkers} active workers</span></Link>}
        <div className={clsx("border-t border-snow/10 px-3 py-3", compact && "px-2")}>
          <div className="flex items-center gap-2">
            {!compact && <div className="min-w-0 flex-1"><div className="truncate text-[11px] font-medium text-snow">{authLoading ? "Loading account…" : user?.name || user?.email || "Signed in"}</div><div className="mt-1 flex items-center gap-1.5 text-[10px] text-navy-400"><span className={clsx("size-1.5 rounded-full", error || runtimeError ? "bg-red-400" : user ? "bg-brand-300" : "bg-navy-400")} />{error || runtimeError ? "Backend unavailable" : user ? "Private beta · hosted workspace" : "Not signed in"}</div>{user && <button type="button" onClick={() => void signOut()} className="mt-1 text-[10px] text-navy-300 hover:text-snow hover:underline">Sign out</button>}</div>}
            <button type="button" aria-label={mobileOpen ? "Close navigation" : compact ? "Expand sidebar" : "Collapse sidebar"} onClick={() => mobileOpen ? setMobileOpen(false) : setCollapsed((value) => !value)} className="flex size-8 shrink-0 items-center justify-center rounded text-navy-300 hover:bg-snow/10 hover:text-snow">{mobileOpen ? <X className="size-4" /> : compact ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}</button>
          </div>
        </div>
      </aside>
      }
      <div className="relative min-w-0 flex-1">
        {!focusedComposer && <header className="glass absolute inset-x-0 top-0 z-30 flex h-14 items-center gap-3 border-b px-4">
          <IconButton icon={Menu} label="Open navigation" aria-expanded={mobileOpen} className="md:hidden" onClick={() => setMobileOpen(true)} />
          <div className="flex min-w-0 items-center gap-2.5"><span className="hidden size-7 items-center justify-center rounded-md border border-line bg-brand-50 text-brand-700 sm:flex"><Globe className="size-3.5" /></span><div><div className="text-[12px] font-semibold text-ink-900">QASCADE workspace</div><div className="hidden text-[10px] text-ink-400 sm:block">Real browser runs · recorded evidence</div></div></div>
          <div className="hidden h-6 w-px bg-line lg:block" />
          <Badge tone="gray" className="hidden lg:inline-flex">{runtime?.browser ?? "Browser QA"}</Badge>
          <div className="flex-1" />
          <button type="button" onClick={() => { setQuery(""); setSearchOpen(true); }} className="hidden h-8 w-56 items-center gap-2 rounded-md border border-line bg-subtle px-2.5 text-[12px] text-ink-400 hover:border-brand-300 lg:flex xl:w-72"><Search className="size-3.5" /><span className="flex-1 text-left">Search runs and pages…</span><span className="kbd">Ctrl K</span></button>
          <IconButton icon={Search} label="Search runs and pages" className="lg:hidden" onClick={() => { setQuery(""); setSearchOpen(true); }} />
          <IconButton icon={RefreshCw} label="Refresh workspace" className={refreshing ? "animate-spin" : undefined} disabled={refreshing} onClick={async () => { setRefreshing(true); try { await refresh(); } finally { setRefreshing(false); } }} />
          <IconButton icon={theme === "light" ? Moon : Sun} label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"} onClick={() => setTheme(theme === "light" ? "dark" : "light")} />
          <IconButton icon={CircleHelp} label="About this workspace" onClick={() => setHelpOpen(true)} />
        </header>}
        <main id="main-scroll" tabIndex={-1} className={focusedComposer ? "h-full flex min-h-0 flex-col overflow-hidden" : fullBleed ? "h-full pt-14 flex min-h-0 flex-col overflow-hidden" : "h-full pt-14 overflow-y-auto scroll-thin"}>
          {fullBleed ? children : <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 sm:py-6">{children}</div>}
        </main>
      </div>
      <Modal open={searchOpen} onClose={() => setSearchOpen(false)} title="Search QASCADE" description="Find a real run or open a workspace page." width="max-w-xl">
        <input className="input" aria-label="Search runs and pages" placeholder="Search by target, brief or run ID" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { const href = matchingCommands[0]?.href ?? (matchingRuns[0] ? runHref(matchingRuns[0].id) : null); if (href) navigate(href); } }} />
        <div className="mt-3 max-h-[45vh] space-y-1 overflow-y-auto">
          {matchingCommands.map((command) => <button key={command.href} onClick={() => navigate(command.href)} className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left hover:bg-subtle"><span className="flex-1"><span className="block text-[13px] font-medium">{command.title}</span><span className="block text-xs text-ink-400">{command.description}</span></span><ChevronRight className="size-3.5 text-ink-400" /></button>)}
          {!!matchingRuns.length && <div className="px-3 pt-3 text-[10px] font-semibold uppercase tracking-wider text-ink-400">Recorded runs</div>}
          {matchingRuns.map((run) => <button key={run.id} onClick={() => navigate(runHref(run.id))} className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left hover:bg-subtle"><PlayCircle className="size-4 shrink-0 text-brand-600" /><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{runTitle(run.prompt)}</span><span className="block text-xs text-ink-400">{run.id.slice(0, 8)} · {relativeTime(run.createdAt)}</span></span><span className="text-xs capitalize text-ink-500">{run.status}</span></button>)}
          {!matchingCommands.length && !matchingRuns.length && <p className="px-3 py-6 text-center text-xs text-ink-500">No matching runs or pages.</p>}
        </div>
      </Modal>
      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="About this workspace" description="QASCADE connects this interface to a local browser-testing backend.">
        <div className="space-y-4 text-[13px] leading-relaxed text-ink-600"><p>A testing brief becomes task-specific workers, observed case outcomes and reported findings. A completed run does not mean every case passed.</p><p>Finding reports can overlap. Issue recordings and screenshots are evidence, not a guarantee of independent reproduction. Legacy findings without focused reproduction boundaries show no video rather than full-session footage.</p><p>This is a private beta. Each account owns its runs; provider credentials stay on the server. Run history and artifacts are stored on the server.</p><div className="flex gap-2"><Button variant="primary" icon={Plus} onClick={() => { setHelpOpen(false); router.push("/exploration"); }}>New test run</Button><Button icon={Check} onClick={() => setHelpOpen(false)}>Got it</Button></div></div>
      </Modal>
    </div>
  );
}
