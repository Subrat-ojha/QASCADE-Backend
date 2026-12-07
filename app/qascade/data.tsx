"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { FindingSummary, RunOptions, RuntimeInfo, Session, SessionSummary } from "@/lib/types";

export async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof value?.error === "string" ? value.error : `Request failed (${response.status}).`);
  if (value === null) throw new Error("The server returned an unreadable response.");
  return value as T;
}

type Resource<T> = { path: string | null; data: T | null; loading: boolean; error: string | null };
function useResource<T>(path: string | null, interval: (data: T | null) => number | null) {
  const [state, setState] = useState<Resource<T>>({ path, data: null, loading: path !== null, error: null });
  const latest = useRef<{ path: string | null; data: T | null }>({ path, data: null });
  const flight = useRef<{ path: string; controller: AbortController; promise: Promise<void> } | null>(null);
  const refresh = useCallback((): Promise<void> => {
    if (path === null) return Promise.resolve();
    if (flight.current?.path === path && !flight.current.controller.signal.aborted) return flight.current.promise;
    flight.current?.controller.abort();
    const controller = new AbortController();
    const promise = (async () => {
      setState((previous) => ({ path, data: previous.path === path ? previous.data : null, loading: previous.path !== path || previous.data === null, error: null }));
      try {
        const data = await requestJson<T>(path, { signal: controller.signal });
        if (controller.signal.aborted) return;
        latest.current = { path, data };
        setState({ path, data, loading: false, error: null });
      } catch (error) {
        if (controller.signal.aborted) return;
        setState((previous) => ({ path, data: previous.path === path ? previous.data : null, loading: false, error: error instanceof Error ? error.message : "Could not reach the backend." }));
      } finally {
        if (flight.current?.controller === controller) flight.current = null;
      }
    })();
    flight.current = { path, controller, promise };
    return promise;
  }, [path]);

  useEffect(() => {
    if (path === null) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await refresh();
      if (cancelled) return;
      const delay = interval(latest.current.path === path ? latest.current.data : null);
      if (delay !== null) timer = setTimeout(poll, delay);
    };
    void poll();
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      if (flight.current?.path === path) flight.current.controller.abort();
    };
  }, [path, interval, refresh]);

  return {
    data: state.path === path ? state.data : null,
    loading: path !== null && (state.path !== path || state.loading),
    error: state.path === path ? state.error : null,
    refresh,
  };
}

const summariesInterval = (data: SessionSummary[] | null) => data?.some((run) => run.status === "running") ? 3000 : 15000;
const sessionInterval = (data: Session | null) => !data || data.status === "running" ? 1000 : null;
const findingsInterval = (data: FindingSummary[] | null) => data?.some((finding) => finding.runStatus === "running") ? 3000 : 15000;
const runtimeInterval = () => 60000;

type WorkspaceData = {
  sessions: SessionSummary[];
  runtime: RuntimeInfo | null;
  loading: boolean;
  error: string | null;
  runtimeError: string | null;
  refresh: () => Promise<void>;
};
const WorkspaceContext = createContext<WorkspaceData | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const runs = useResource<SessionSummary[]>("/api/sessions", summariesInterval);
  const configuration = useResource<RuntimeInfo>("/api/runtime", runtimeInterval);
  const refresh = useCallback(async () => { await Promise.all([runs.refresh(), configuration.refresh()]); }, [runs.refresh, configuration.refresh]);
  return <WorkspaceContext.Provider value={{ sessions: runs.data ?? [], runtime: configuration.data, loading: runs.loading, error: runs.error, runtimeError: configuration.error, refresh }}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("WorkspaceProvider is required.");
  return context;
}

export function useSession(id: string | null) {
  const resource = useResource<Session>(id ? `/api/sessions/${encodeURIComponent(id)}` : null, sessionInterval);
  return { session: resource.data, loading: resource.loading, error: resource.error, refresh: resource.refresh };
}

export function useFindings() {
  const resource = useResource<FindingSummary[]>("/api/findings", findingsInterval);
  return { findings: resource.data ?? [], loading: resource.loading, error: resource.error, refresh: resource.refresh };
}

export function createRun(prompt: string, options?: RunOptions, files: File[] = []) {
  if (files.length) {
    const form = new FormData();
    form.set("prompt", prompt);
    if (options) form.set("options", JSON.stringify(options));
    for (const file of files) form.append("fixtures", file, file.name);
    return requestJson<{ id: string }>("/api/sessions", { method: "POST", body: form });
  }
  return requestJson<{ id: string }>("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt, options }) });
}

export function stopRun(id: string) {
  return requestJson<{ stopped: boolean }>(`/api/sessions/${encodeURIComponent(id)}/stop`, { method: "POST" });
}
