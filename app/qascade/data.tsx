"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { FindingSummary, JiraIssueLink, RunCredentials, RunOptions, RuntimeInfo, Session, SessionSummary } from "@/lib/types";
import type { KnowledgeBase, KnowledgeSummary } from "@/lib/knowledge-model";
import type { GithubConnection, GithubPull, GithubRepository, ImpactDetail, ImpactSummary } from "@/lib/impact-types";
import type { SuiteDetail, SuiteExecution, SuiteSummary } from "@/lib/suite-types";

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

export type JiraRunRequest = { retestKnown: boolean; autoFile: boolean; label?: string; issueKey?: string };

export function createRun(prompt: string, options?: RunOptions, files: File[] = [], credentials?: RunCredentials, jira?: JiraRunRequest, knowledgeBaseId?: string, reviewStrategy = false, useMemory = false) {
  if (files.length) {
    const form = new FormData();
    form.set("prompt", prompt);
    if (reviewStrategy) form.set("reviewStrategy", "true");
    form.set("useMemory", String(useMemory));
    if (options) form.set("options", JSON.stringify(options));
    if (credentials) form.set("credentials", JSON.stringify(credentials));
    if (jira) form.set("jira", JSON.stringify(jira));
    if (knowledgeBaseId) form.set("knowledgeBaseId", knowledgeBaseId);
    for (const file of files) form.append("fixtures", file, file.name);
    return requestJson<{ id: string }>("/api/sessions", { method: "POST", body: form });
  }
  return requestJson<{ id: string }>("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt, options, credentials, jira, reviewStrategy, useMemory, ...(knowledgeBaseId && { knowledgeBaseId }) }) });
}

/** Sends an instruction to the running agents; workerId targets one worker, otherwise all of them. */
export function sendGuidance(id: string, text: string, workerId?: string) {
  return requestJson<{ id: number }>(`/api/sessions/${encodeURIComponent(id)}/guidance`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, ...(workerId && { workerId }) }) });
}

export function stopRun(id: string) {
  return requestJson<{ stopped: boolean }>(`/api/sessions/${encodeURIComponent(id)}/stop`, { method: "POST" });
}

const jiraPath = (sessionId: string, bugId: number) => `/api/sessions/${encodeURIComponent(sessionId)}/bugs/${bugId}/jira`;

export function getJiraIssue(sessionId: string, bugId: number, signal?: AbortSignal) {
  return requestJson<{ configured: boolean; projectKey?: string; issue: JiraIssueLink | null }>(jiraPath(sessionId, bugId), { signal });
}

export function createJiraIssue(sessionId: string, bugId: number) {
  return requestJson<{ issue: JiraIssueLink; existing?: boolean; attachmentError?: string; warning?: string }>(jiraPath(sessionId, bugId), { method: "POST" });
}

const githubInterval = () => 60000;
export function useGithubConnection() {
  return useResource<GithubConnection>("/api/integrations/github", githubInterval);
}
export function useGithubRepositories(enabled: boolean) {
  return useResource<{ repositories: GithubRepository[] }>(enabled ? "/api/integrations/github/repositories" : null, githubInterval);
}
export function useGithubPulls(repository: string) {
  return useResource<{ pulls: GithubPull[] }>(repository ? `/api/integrations/github/pulls?repository=${encodeURIComponent(repository)}` : null, githubInterval);
}
const impactHistoryInterval = () => 15000;
export function useImpactHistory() {
  return useResource<{ impacts: ImpactSummary[] }>("/api/change-impact", impactHistoryInterval);
}
const impactInterval = (data: ImpactDetail | null) => !data || data.impact.status === "analyzing" || data.headStatus === "running" || data.baseStatus === "running" ? 3000 : null;
export function useImpact(id: string | null) {
  return useResource<ImpactDetail>(id ? `/api/change-impact/${encodeURIComponent(id)}` : null, impactInterval);
}

const suitesInterval = () => 15000;
const noPolling = () => null;
export function useKnowledgeList() {
  return useResource<{ knowledge: KnowledgeSummary[] }>("/api/knowledge", noPolling);
}
export function useKnowledgeBase(id: string | null) {
  return useResource<{ knowledge: KnowledgeBase }>(id ? `/api/knowledge/${encodeURIComponent(id)}` : null, noPolling);
}

export function useRegressionSuites() {
  return useResource<{ suites: SuiteSummary[] }>("/api/regression-suites", suitesInterval);
}
const suiteDetailInterval = (data: SuiteDetail | null) => data?.executions.some((execution) => execution.status === "running" || execution.status === "starting") ? 3000 : 15000;
export function useRegressionSuite(id: string | null) {
  return useResource<SuiteDetail>(id ? `/api/regression-suites/${encodeURIComponent(id)}` : null, suiteDetailInterval);
}
const suiteExecutionInterval = (data: { execution: SuiteExecution } | null) => !data || data.execution.status === "starting" || data.execution.status === "running" ? 2000 : null;
export function useRegressionExecution(suiteId: string, executionId: string | null) {
  return useResource<{ execution: SuiteExecution }>(executionId ? `/api/regression-suites/${encodeURIComponent(suiteId)}/runs/${encodeURIComponent(executionId)}` : null, suiteExecutionInterval);
}
