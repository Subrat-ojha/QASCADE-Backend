"use client";

import { Fragment, Suspense, useEffect, useState, type MouseEventHandler, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BookOpen, ArrowUpRight, Bug, ChevronsUpDown, CircleHelp, Compass, GitCompareArrows, LayoutDashboard, ListChecks, LogOut, Moon, PlayCircle,
  PanelsTopLeft, Plus, Radio, RefreshCw, Search, SearchCode, Settings, ShieldCheck, Sun, Workflow, type LucideIcon,
} from "lucide-react";
import { cn } from "cn";
import { useWorkspace } from "./data";
import { useAppearance } from "./appearance";
import { useAuth } from "./auth";
import { findingKey, relativeTime, runHref, runTitle } from "./format";
import { LogoMark, LogoWordmark } from "./components/ui/Logo";
import { StatusBadge } from "./components/ui/Badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuBadge,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Page = { href: string; label: string; icon: LucideIcon; hint: string };

const WORKSPACE: Page[] = [
  { href: "/overview", label: "Overview", icon: LayoutDashboard, hint: "Activity across your runs" },
  { href: "/applications", label: "Applications", icon: PanelsTopLeft, hint: "Review test history, changes and regression by website" },
  { href: "/exploration", label: "QASCADE AI", icon: Plus, hint: "Describe what to test" },
  { href: "/exploration/live", label: "Live run", icon: Radio, hint: "Watch agents work" },
  { href: "/bugs", label: "Findings", icon: Bug, hint: "Agent-reported bugs" },
  { href: "/change-impact", label: "Change Impact", icon: GitCompareArrows, hint: "Analyze pull requests and verify affected journeys" },
  { href: "/scenario-discovery", label: "Scenario Discovery", icon: Compass, hint: "Explore states and review evidence-linked scenarios" },
  { href: "/regression-suites", label: "Regression Suite", icon: Workflow, hint: "Saved assertions, scheduled checks and run history" },
  { href: "/knowledge", label: "Knowledge", icon: BookOpen, hint: "Requirements, rules and workflows agents test against" },
];
const MORE: Page[] = [
  { href: "/executions", label: "Executions", icon: PlayCircle, hint: "Run history and logs" },
  { href: "/scenarios", label: "Test cases", icon: ListChecks, hint: "Recorded test cases" },
  { href: "/settings", label: "Settings", icon: Settings, hint: "Appearance, integrations and runtime" },
];
const PLANNED: { label: string; icon: LucideIcon }[] = [
  { label: "Defect Prevention", icon: ShieldCheck },
  { label: "Failure Investigation", icon: SearchCode },
];
const ALL_PAGES = [...WORKSPACE, ...MORE];

function isActive(pathname: string, href: string) {
  if (href === "/exploration") return pathname === "/exploration";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="flex h-svh items-center justify-center text-sm text-muted-foreground">Loading QASCADE workspace…</div>}><ShellInner>{children}</ShellInner></Suspense>;
}

function ShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { theme } = useAppearance();
  // Collapse to icons on narrower laptops; people can still toggle it (Ctrl+B).
  const [open, setOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1100px)");
    const apply = () => setOpen(!mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => { document.getElementById("main-scroll")?.scrollTo({ top: 0 }); }, [pathname]);

  if (pathname.startsWith("/auth")) {
    return <div className="flex min-h-full items-center justify-center bg-muted/40 p-6">{children}<Toaster theme={theme} richColors closeButton /></div>;
  }

  // The composer and the live run manage their own scrolling panes.
  const fullBleed = pathname === "/exploration" || pathname === "/exploration/live";

  return (
    <SidebarProvider open={open} onOpenChange={setOpen} className="h-svh overflow-hidden">
      <a href="#main-scroll" className="skip-link">Skip to content</a>
      <AppSidebar onHelp={() => setHelpOpen(true)} />
      <SidebarInset className="min-w-0 overflow-hidden">
        <AppHeader onSearch={() => setSearchOpen(true)} onHelp={() => setHelpOpen(true)} />
        <div id="main-scroll" tabIndex={-1} className={cn("min-h-0 flex-1 outline-none", fullBleed ? "flex flex-col overflow-hidden" : "overflow-y-auto")}>
          {fullBleed ? children : <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>}
        </div>
      </SidebarInset>
      <SearchPalette open={searchOpen} onOpenChange={setSearchOpen} />
      <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
      <Toaster theme={theme} richColors closeButton position="bottom-right" />
    </SidebarProvider>
  );
}

function AppSidebar({ onHelp }: { onHelp: () => void }) {
  const pathname = usePathname();
  const { sessions } = useWorkspace();
  const { setOpenMobile } = useSidebar();
  const running = sessions.filter((run) => run.status === "running");
  const live = running[0];
  useEffect(() => { setOpenMobile(false); }, [pathname, setOpenMobile]);

  const item = (page: Page) => (
    <SidebarMenuItem key={page.href}>
      <SidebarMenuButton asChild isActive={isActive(pathname, page.href)} tooltip={page.label}>
        <Link href={page.href}><page.icon /><span>{page.label}</span></Link>
      </SidebarMenuButton>
      {page.href === "/exploration/live" && running.length > 0 && <SidebarMenuBadge className="bg-primary/10 text-primary">{running.length}</SidebarMenuBadge>}
    </SidebarMenuItem>
  );

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link href="/overview" aria-label="QASCADE overview">
                <span className="hidden size-8 shrink-0 items-center justify-center group-data-[collapsible=icon]:flex"><LogoMark className="size-8" /></span>
                <LogoWordmark className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden" />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarMenu>{WORKSPACE.map(item)}</SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Records</SidebarGroupLabel>
          <SidebarMenu>{MORE.map(item)}</SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Coming soon</SidebarGroupLabel>
          <SidebarMenu>
            {PLANNED.map((planned) => (
              <SidebarMenuItem key={planned.label}>
                <SidebarMenuButton aria-disabled tooltip={`${planned.label} · coming soon`} className="text-sidebar-foreground/50">
                  <planned.icon /><span>{planned.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        {live && pathname !== "/exploration/live" && (
          <Link href={runHref(live.id)} className="group/live block rounded-lg border bg-background p-3 text-sm shadow-xs transition-colors hover:border-primary/40 group-data-[collapsible=icon]:hidden">
            <span className="flex items-center gap-2 font-medium"><span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" /><span className="relative inline-flex size-2 rounded-full bg-primary" /></span>Testing in progress<ArrowUpRight className="ml-auto size-3.5 text-muted-foreground group-hover/live:text-foreground" /></span>
            <span className="mt-1.5 block truncate text-xs text-muted-foreground">{runTitle(live.prompt)}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{live.activeWorkers} active {live.activeWorkers === 1 ? "agent" : "agents"}</span>
          </Link>
        )}
        <UserMenu onHelp={onHelp} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function UserMenu({ onHelp }: { onHelp: () => void }) {
  const { user, loading, signOut } = useAuth();
  const { error, runtimeError } = useWorkspace();
  const { theme, setTheme } = useAppearance();
  const { isMobile } = useSidebar();
  const name = loading ? "Loading account…" : user?.name || user?.email || "Not signed in";
  const initials = (user?.name || user?.email || "?").split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join("");
  const offline = Boolean(error || runtimeError);
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent" tooltip={name}>
              <span className="relative shrink-0">
                <Avatar className="size-8 rounded-lg"><AvatarFallback className="rounded-lg bg-primary/10 text-xs font-semibold text-primary">{initials}</AvatarFallback></Avatar>
                <span className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-sidebar", offline ? "bg-destructive" : user ? "bg-emerald-500" : "bg-muted-foreground")} aria-hidden="true" />
              </span>
              <span className="grid flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden"><span className="truncate font-medium">{name}</span><span className="truncate text-xs text-muted-foreground">{offline ? "Backend unavailable" : user?.email && user.name ? user.email : "Private beta"}</span></span>
              <ChevronsUpDown className="ml-auto size-4 group-data-[collapsible=icon]:hidden" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side={isMobile ? "bottom" : "right"} align="end" sideOffset={4} className="min-w-56 rounded-lg">
            <DropdownMenuLabel className="font-normal"><div className="truncate font-medium">{name}</div>{user?.email && <div className="truncate text-xs text-muted-foreground">{user.email}</div>}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={(event) => setTheme(theme === "light" ? "dark" : "light", event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined)}>{theme === "light" ? <Moon /> : <Sun />}{theme === "light" ? "Dark theme" : "Light theme"}</DropdownMenuItem>
            <DropdownMenuItem asChild><Link href="/settings"><Settings />Settings</Link></DropdownMenuItem>
            <DropdownMenuItem onSelect={onHelp}><CircleHelp />About this workspace</DropdownMenuItem>
            {user && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => void signOut()}><LogOut />Sign out</DropdownMenuItem></>}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function useCrumbs(): { label: string; href?: string }[] {
  const pathname = usePathname();
  const params = useSearchParams();
  const { sessions } = useWorkspace();
  if (pathname.startsWith("/bugs/")) {
    const [, , runId, bugId] = pathname.split("/");
    return [{ label: "Findings", href: "/bugs" }, { label: runTitle(sessions.find((run) => run.id === runId)?.prompt ?? "Run"), href: `/bugs?session=${runId}` }, { label: /^\d+$/.test(bugId) ? findingKey(runId, Number(bugId)) : `#${bugId}` }];
  }
  if (pathname === "/exploration/live") {
    const id = params.get("session");
    const run = id ? sessions.find((item) => item.id === id) : undefined;
    return [{ label: "Live run", href: "/exploration/live" }, ...(run ? [{ label: runTitle(run.prompt) }] : [])];
  }
  const page = ALL_PAGES.find((item) => isActive(pathname, item.href));
  return page ? [{ label: page.label }] : [];
}

function AppHeader({ onSearch, onHelp }: { onSearch: () => void; onHelp: () => void }) {
  const crumbs = useCrumbs();
  const { refresh } = useWorkspace();
  const { theme, setTheme } = useAppearance();
  const [refreshing, setRefreshing] = useState(false);
  const iconButton = (label: string, icon: ReactNode, onClick: MouseEventHandler<HTMLButtonElement>, extra?: string) => (
    <Tooltip>
      <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} className={extra}>{icon}</Button></TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:px-4">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
      <Breadcrumb className="min-w-0">
        <BreadcrumbList className="flex-nowrap">
          {crumbs.map((crumb, index) => (
            <Fragment key={`${crumb.label}-${index}`}>
              {index > 0 && <BreadcrumbSeparator className="hidden sm:block" />}
              <BreadcrumbItem className={cn("min-w-0", index < crumbs.length - 1 && "hidden sm:inline-flex")}>
                {crumb.href && index < crumbs.length - 1
                  ? <BreadcrumbLink asChild><Link href={crumb.href} className="max-w-[220px] truncate">{crumb.label}</Link></BreadcrumbLink>
                  : <BreadcrumbPage className="max-w-[260px] truncate">{crumb.label}</BreadcrumbPage>}
              </BreadcrumbItem>
            </Fragment>
          ))}
        </BreadcrumbList>
      </Breadcrumb>
      <div className="flex-1" />
      <Button variant="outline" size="sm" onClick={onSearch} className="hidden w-60 justify-start gap-2 text-muted-foreground md:inline-flex lg:w-72">
        <Search />
        <span className="flex-1 text-left font-normal">Search runs and pages…</span>
        <kbd className="pointer-events-none rounded border bg-muted px-1.5 font-mono text-[10px] font-medium">Ctrl K</kbd>
      </Button>
      {iconButton("Search runs and pages", <Search />, onSearch, "md:hidden")}
      {iconButton("Refresh workspace", <RefreshCw className={cn(refreshing && "animate-spin")} />, async () => { setRefreshing(true); try { await refresh(); } finally { setRefreshing(false); } })}
      {iconButton(theme === "light" ? "Switch to dark theme" : "Switch to light theme", theme === "light" ? <Moon /> : <Sun />, (event) => setTheme(theme === "light" ? "dark" : "light", event.currentTarget))}
      {iconButton("About this workspace", <CircleHelp />, onHelp, "hidden sm:inline-flex")}
    </header>
  );
}

function SearchPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const { sessions } = useWorkspace();
  const go = (href: string) => { onOpenChange(false); router.push(href); };
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Search QASCADE" description="Find a run or open a page.">
      <CommandInput placeholder="Search runs by target or brief, or jump to a page…" />
      <CommandList>
        <CommandEmpty>No matching runs or pages.</CommandEmpty>
        <CommandGroup heading="Actions">
          <CommandItem value="start new test run" onSelect={() => go("/exploration")}><Plus />Start a new test run</CommandItem>
        </CommandGroup>
        <CommandGroup heading="Pages">
          {ALL_PAGES.map((page) => <CommandItem key={page.href} value={`${page.label} ${page.hint}`} onSelect={() => go(page.href)}><page.icon />{page.label}<CommandShortcut className="tracking-normal">{page.hint}</CommandShortcut></CommandItem>)}
        </CommandGroup>
        {sessions.length > 0 && <CommandSeparator />}
        {sessions.length > 0 && (
          <CommandGroup heading="Recent runs">
            {sessions.slice(0, 20).map((run) => (
              <CommandItem key={run.id} value={`${run.prompt} ${run.id}`} onSelect={() => go(runHref(run.id))}>
                <PlayCircle />
                <span className="min-w-0 flex-1 truncate">{runTitle(run.prompt)}</span>
                <span className="text-xs text-muted-foreground">{relativeTime(run.createdAt)}</span>
                <StatusBadge status={run.status} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}

function HelpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>About this workspace</DialogTitle>
          <DialogDescription>QASCADE turns a testing brief into AI agents that drive real browsers.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>Each brief becomes task-specific agents, observed test-case outcomes and reported findings. A completed run does not mean every case passed.</p>
          <p>Findings can overlap. Clips and screenshots are evidence, not a guarantee of independent reproduction. Older findings without marked reproduction steps show no clip rather than full-session footage.</p>
          <p>This is a private beta. Each account owns its runs; provider keys stay on the server, along with run history and evidence.</p>
          <p className="text-xs">Shortcuts: <Badge variant="outline">Ctrl K</Badge> search · <Badge variant="outline">Ctrl B</Badge> toggle sidebar</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button onClick={() => { onOpenChange(false); router.push("/exploration"); }}><Plus />New test run</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
