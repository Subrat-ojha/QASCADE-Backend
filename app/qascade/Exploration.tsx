"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowUp, ArrowUpRight, Loader2, MessageSquarePlus, Paperclip, Sparkles, X } from "lucide-react";
import { createRun, useSession, useWorkspace } from "./data";
import { relativeTime, runHref, runTitle } from "./format";
import { AiIcon } from "./components/ui/AiIcon";
import { Badge, StatusBadge } from "./components/ui/Badge";
import { ErrorState, LoadingState } from "./components/ui/Feedback";
import { targetUrls } from "@/lib/targets";

const prompts = [
  { title: "Explore the main user flows", prompt: "Explore the main user-facing flows. Check navigation, forms, and clear success or error feedback. Do not submit purchases or perform destructive actions." },
  { title: "Test sign-in and validation", prompt: "Test the sign-in form with valid and invalid input. Check field validation, error messages, and keyboard accessibility. Do not change account credentials." },
  { title: "Review mobile navigation", prompt: "Inspect navigation and key pages at desktop and mobile widths. Report clipped content, inaccessible controls, or broken responsive behavior." },
  { title: "Check a checkout journey safely", prompt: "Review the cart and checkout flow through the last step before placing an order. Do not submit an order or enter real personal or payment data." },
];

export default function Exploration() {
  const router = useRouter();
  const params = useSearchParams();
  const from = params.get("from");
  const source = useSession(from);
  const { sessions, runtime, loading, error, runtimeError, refresh } = useWorkspace();
  const [message, setMessage] = useState("");
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  const [askForTarget, setAskForTarget] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const copied = useRef<string | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const fixtureInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!from || !source.session || copied.current === from) return;
    copied.current = from;
    setMessage(source.session.prompt);
  }, [from, source.session]);

  const targets = targetUrls(message);
  const ready = !!runtime?.configured && !!message.trim() && !starting && !(from && source.loading);
  const recent = sessions.slice(0, 12);


  function newTest() {
    copied.current = null;
    setMessage("");
    setSelectedTarget(null);
    setAskForTarget(false);
    setStartError(null);
    setFiles([]);
    router.replace("/exploration");
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const next = [...files, ...Array.from(list)];
    if (next.length > 5) { setStartError("Attach at most 5 fixture files to a run."); return; }
    if (next.some((file) => file.size > 10 * 1024 * 1024)) { setStartError("Each fixture must be 10 MiB or smaller."); return; }
    setFiles(next);
    setStartError(null);
  }

  function removeFile(index: number) {
    setFiles(files.filter((_, position) => position !== index));
  }

  function choosePrompt(value: string) {
    setMessage(value);
    setSelectedTarget(null);
    setAskForTarget(false);
    setStartError(null);
    requestAnimationFrame(() => composer.current?.focus());
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    const target = selectedTarget ?? targets[0];
    if (!target) {
      setAskForTarget(true);
      return;
    }
    if (targets.length > 1 && !selectedTarget) {
      setAskForTarget(true);
      return;
    }
    setStarting(true);
    setAskForTarget(false);
    setStartError(null);
    if (files.length > 5) { setStarting(false); setStartError("Attach at most 5 fixture files to a run."); return; }
    if (files.some((file) => file.size > 10 * 1024 * 1024)) { setStarting(false); setStartError("Each fixture must be 10 MiB or smaller."); return; }
    try {
      const run = await createRun(`${target}\n\n${message.trim()}`, undefined, files);
      void refresh();
      router.push(runHref(run.id));
    } catch (cause) {
      setStartError(cause instanceof Error ? cause.message : "The testing run could not be started.");
      setStarting(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-canvas">
      <aside className="hidden w-[250px] shrink-0 flex-col border-r border-line bg-surface md:flex">
        <div className="border-b border-line p-3">
          <button type="button" onClick={newTest} className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-navy-900 text-sm font-medium text-snow transition-colors hover:bg-navy-800"><MessageSquarePlus className="size-4" />New test run</button>
        </div>
        <div className="px-4 pb-2 pt-4 text-[10px] font-semibold uppercase tracking-wider text-ink-400">Recent test runs</div>
        <nav aria-label="Recent test runs" className="flex-1 overflow-y-auto scroll-thin px-2 pb-3">
          {loading && !recent.length ? <LoadingState label="Loading run history…" /> : error ? <ErrorState message={error} onRetry={() => void refresh()} /> : !recent.length ? <p className="px-3 py-4 text-center text-xs leading-relaxed text-ink-400">No test runs yet. Your runs will appear here.</p> : recent.map((run) => <Link key={run.id} href={runHref(run.id)} className="mb-1 block rounded-md px-3 py-2.5 transition-colors hover:bg-subtle"><span className="block truncate text-xs font-medium text-ink-800">{runTitle(run.prompt)}</span><span className="mt-1 flex items-center gap-1.5 text-[10px] text-ink-400"><StatusBadge status={run.status} />{relativeTime(run.createdAt)}</span><span className="mt-1 block truncate text-[10px] text-ink-400">{run.bugs} reported {run.bugs === 1 ? "finding" : "findings"}</span></Link>)}
        </nav>
        <div className="border-t border-line px-3 py-3 text-[10px] leading-relaxed text-ink-400">Open a run to review its agents, cases, findings, activity, and evidence in one session.</div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4 sm:px-6">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-50"><AiIcon className="size-5" /></span>
          <div className="min-w-0"><div className="truncate text-[14px] font-semibold text-ink-900">Qascade AI</div><div className="text-[10px] text-ink-500">Browser testing assistant</div></div>
          <div className="flex-1" />
          <Badge tone="gray">{runtime?.browser ?? "Chromium"}</Badge>
          <Badge tone={runtime?.configured ? "green" : "amber"} dot>{runtime?.configured ? "AI ready" : "AI unavailable"}</Badge>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto scroll-thin">
          <div className="mx-auto flex w-full max-w-[900px] flex-1 flex-col items-center justify-center px-4 py-8 sm:px-8">
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-brand-50"><AiIcon className="size-9" /></div>
            <h1 className="text-center text-2xl font-semibold tracking-tight text-ink-900 sm:text-[28px]">New test run</h1>
            <p className="mt-2 max-w-xl text-center text-sm leading-relaxed text-ink-500">Describe what you want tested. Add a target URL if you know it; QASCADE will ask if it needs clarification.</p>
            {from && <div className="mt-4 w-full max-w-2xl rounded-lg border border-brand-100 bg-brand-50/50 p-3 text-xs text-ink-600">{source.loading ? "Loading the earlier run brief…" : source.error ? <ErrorState message={source.error} onRetry={() => void source.refresh()} /> : <>This uses the previous run&apos;s brief to start a <strong>new</strong> test. The plan and findings will be generated again; this is not a recording replay.</>}</div>}

            <div className="mt-7 grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Example testing requests">
              {prompts.map((item) => <button key={item.title} type="button" onClick={() => choosePrompt(item.prompt)} className="group min-h-[68px] rounded-xl border border-line bg-surface px-4 py-3 text-left transition-colors hover:border-brand-300 hover:bg-brand-50/40"><span className="flex items-start gap-3"><Sparkles className="mt-0.5 size-4 shrink-0 text-brand-600" /><span className="min-w-0 flex-1 text-[13px] text-ink-600">{item.title}</span><ArrowUpRight className="size-3.5 shrink-0 text-ink-300 transition-colors group-hover:text-brand-600" /></span></button>)}
            </div>
          </div>

          <div className="w-full shrink-0 px-4 pb-3 sm:px-8">
            <div className="mx-auto max-w-[900px]">
              {runtimeError && <div className="mb-2"><ErrorState message={runtimeError} onRetry={() => void refresh()} /></div>}
              {startError && <div role="alert" className="mb-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"><AlertCircle className="mt-0.5 size-4 shrink-0" /><span>{startError}</span></div>}
              {askForTarget && <div role="status" className="mb-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-3 text-sm text-ink-700" aria-live="polite">
                <p className="font-medium">{targets.length > 1 ? "Which application should I test?" : "Which application URL should I test?"}</p>
                {targets.length > 1 ? <div className="mt-2 flex flex-wrap gap-2">{targets.map((target) => <button key={target} type="button" onClick={() => { setSelectedTarget(target); setAskForTarget(false); }} className="rounded-md border border-brand-200 bg-white px-3 py-1.5 text-xs text-brand-800 hover:bg-brand-100">{new URL(target).host}</button>)}</div> : <p className="mt-1 text-xs text-ink-500">Add the site&apos;s URL anywhere in your request, then send it again.</p>}
              </div>}
              {runtime && !runtime.configured && <p className="mb-2 text-xs text-amber-700">A provider key is not configured on the server. Ask the workspace operator to configure the model provider before starting a run.</p>}
              <form onSubmit={start} className="rounded-2xl border border-line bg-surface shadow-card focus-within:border-brand-300 focus-within:ring-2 focus-within:ring-brand-100">
                <label htmlFor="test-request" className="sr-only">Testing request and optional application URL</label>
                <textarea ref={composer} id="test-request" required rows={3} className="max-h-48 min-h-[112px] w-full resize-y bg-transparent px-4 pt-3.5 text-sm leading-relaxed text-ink-900 placeholder:text-ink-400 focus:outline-none" placeholder="Describe what you want tested and include the site URL if you know it…" value={message} onChange={(event) => { setMessage(event.target.value); setSelectedTarget(null); setAskForTarget(false); setStartError(null); }} disabled={starting} />
                <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2.5">
                  <button type="button" onClick={() => fixtureInput.current?.click()} disabled={starting} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] text-ink-500 hover:bg-subtle hover:text-ink-900 disabled:opacity-40"><Paperclip className="size-3.5" />Fixtures</button>
                  <input ref={fixtureInput} type="file" multiple className="sr-only" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[10px] text-ink-400">If the target is missing or ambiguous, QASCADE will ask you.</span>
                  {selectedTarget && <span className="hidden max-w-[180px] truncate text-[10px] text-ink-400 sm:inline">Target: {new URL(selectedTarget).host}</span>}
                  <button type="submit" aria-label="Send testing request" disabled={!ready} className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40">{starting ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}</button>
                </div>
                {files.length > 0 && <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-2">
                  <span className="text-[10px] text-ink-400">Run fixtures:</span>
                  {files.map((file, index) => <span key={`${file.name}-${index}`} className="inline-flex max-w-full items-center gap-1 rounded border border-line bg-subtle px-1.5 py-0.5 text-[10px] text-ink-600"><Paperclip className="size-3 shrink-0" /><span className="truncate">{file.name}</span><button type="button" onClick={() => removeFile(index)} aria-label={`Remove ${file.name}`} className="shrink-0 text-ink-400 hover:text-red-600"><X className="size-3" /></button></span>)}
                </div>}
              </form>
              <p className="mt-2 text-center text-[10px] leading-relaxed text-ink-400">A real browser session will start. Only test sites you are authorized to access. Fixtures are available to this run only; DOCX, PDF, TXT, JSON, CSV, MD and HTML contents can be inspected.</p>
              <div aria-live="polite" className="sr-only">{starting ? "Starting browser test" : ""}</div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

