import type { TokenUsage } from "./types";

export type GithubRepository = { fullName: string; private: boolean; defaultBranch: string };
export type GithubPull = { number: number; title: string; url: string; headSha: string; baseSha: string };
/** `configured`: a user can connect (personal token); `appConfigured`: the operator's GitHub App is also available. */
export type GithubConnection = { configured: boolean; appConfigured?: boolean; connected: boolean; recoveryRequired?: boolean; connectionId?: string; login?: string; repositories?: string[]; installationUrl?: string; method?: "token" | "app" };
export type ChangedFile = { path: string; previousPath?: string; status: string; patch?: string; additions: number; deletions: number };
export type RepositorySource = { path: string; content: string; revision: "base" | "head" };
export type PullSnapshot = GithubPull & {
  repository: string;
  body: string;
  files: ChangedFile[];
  sources: RepositorySource[];
  warnings: string[];
  headUrl?: string;
  baseUrl?: string;
};
export type DependencyImpact = {
  changedFiles: string[];
  affectedFiles: { path: string; via: string[] }[];
  warnings: string[];
};
export type ImpactEvidence = { sessionId: string; workerId: string; caseId: string };
export type SelectedImpactTest = {
  id: string;
  title: string;
  reason: string;
  kind: "existing" | "new";
  priority: "required" | "recommended";
  affectedFiles: string[];
  evidence: ImpactEvidence[];
  expectations: { base: string | null; head: string | null };
};
export type ConnectedImpact = {
  applicationOrigin?: string;
  id: string;
  repository: string;
  pullNumber: number;
  title: string;
  url: string;
  baseSha: string;
  headSha: string;
  createdAt: number;
  status: "analyzing" | "ready" | "error";
  summary: string;
  tests: SelectedImpactTest[];
  graph: DependencyImpact;
  warnings: string[];
  usage: TokenUsage;
  headUrl?: string;
  baseUrl?: string;
  headRunId?: string;
  baseRunId?: string;
  error?: string;
  selectedIds?: string[];
  compare?: boolean;
};
export type ImpactComparison = {
  status: "waiting" | "complete";
  rows: { testId: string; title: string; base: string; head: string; change: "regression" | "resolved" | "unchanged" | "inconclusive"; baseCaseLinks: ImpactEvidence[]; headCaseLinks: ImpactEvidence[] }[];
};

export type ImpactSummary = Pick<ConnectedImpact, "id" | "repository" | "pullNumber" | "title" | "status" | "createdAt" | "headRunId" | "baseRunId"> & { origins: string[] };
export type ImpactDetail = { impact: ConnectedImpact; comparison: ImpactComparison | null; headStatus?: string; baseStatus?: string };
