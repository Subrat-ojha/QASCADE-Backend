import type { RunKnowledge } from "./knowledge-model";
import type { QaMemory } from "./qa-memory";
import type { DiscoveryConfig } from "./scenario-types";

export type Severity = "critical" | "high" | "medium" | "low";

export type ConsoleLevel = "error" | "warning" | "info" | "debug" | "log";

export type ConsoleEntry = {
  at: number;
  level: ConsoleLevel;
  text: string;
  url?: string;
};

export type NetworkEntry = {
  at: number;
  method: string;
  url: string;
  status: number;
  resourceType?: string;
  error?: string;
};

export type ReplaySegment = { video: string; start: number; end: number };

export type TestCase = {
  id: string;
  title: string;
  status: "pending" | "running" | "passed" | "failed" | "blocked" | "not_applicable";
  /** Unix milliseconds when the current terminal outcome was established. */
  completedAt?: number;
  notes?: string;
  bugIds?: number[];
  visualCheckpoint?: string;
  qa?: {
    technique: string;
    impact: 1 | 2 | 3;
    likelihood: 1 | 2 | 3;
    risk: string;
    oracle: string;
    requirementIds: string[];
    followUpOf?: string;
  };
};

export type Bug = {
  id: number;
  title: string;
  severity: Severity;
  description: string;
  steps: string[];
  expected: string;
  actual: string;
  url: string;
  screenshot?: string;
  replay?: { kind: "reproduction" | "context"; segments: ReplaySegment[] };
  sourceSessionId?: string;
  sourceWorker?: string;
  businessImpact?: string;
  causeHypothesis?: string;
  verification?: {
    status: "reproduced" | "not_reproduced" | "inconclusive";
    workerId: string;
    notes: string;
    screenshot?: string;
  };
  /** Key of the known Jira issue this finding re-confirms (from report_bug known_issue); such findings are never filed again. */
  jiraKey?: string;
};

export type SessionEvent = { at: number; workerId?: string; workerName?: string } & (
  | { type: "message"; text: string }
  | { type: "step"; label: string; ok: boolean; detail?: string; screenshot?: string }
  | {
      type: "trace";
      phase: "request" | "knowledge" | "discovery" | "planning" | "worker" | "model" | "browser" | "consolidation";
      status: "started" | "completed" | "failed" | "stopped" | "skipped";
      text: string;
      detail?: string;
      durationMs?: number;
      usage?: Pick<TokenUsage, "input" | "output">;
    }
  | { type: "bug"; bugId: number }
  | { type: "error"; text: string }
  | { type: "guidance"; text: string }
);

/** A message received by a worker's disposable inbox. Content is untrusted email text. */
export type InboxMessage = { id: string; from: string; subject: string; receivedAt: number; text: string };

export type WorkerInbox = { address: string; messages: InboxMessage[]; checkedAt?: number };

/** Non-secret description of a user-supplied test account; the password is never stored on the session. */
export type RunAccount = { username: string; loginUrl?: string; hasNotes?: boolean };

/** Test-account details submitted with a run. Only the server and worker see the password. */
export type RunCredentials = { username: string; password: string; loginUrl?: string; notes?: string };

export type SessionStatus = "running" | "complete" | "stopped" | "error";

export type RunOptions = {
  maxWorkers?: number;
  concurrency?: number;
  maxSteps?: number;
};

export type CaseCounts = {
  total: number;
  pending: number;
  running: number;
  passed: number;
  failed: number;
  blocked: number;
  not_applicable: number;
};

/** Model token usage reported by the provider. `calls` counts responses that reported usage. */
export type TokenUsage = { input: number; output: number; calls: number };

/** Configured model prices in US dollars per million tokens, used to estimate run cost. */
export type LlmPricing = { configured: boolean; inputPerMTok?: number; outputPerMTok?: number };

export type RuntimeInfo = {
  configured: boolean;
  browser: "Chromium";
  vision: boolean;
  defaults: Required<RunOptions>;
  bounds: { maxWorkers: number; concurrency: number; maxSteps: number };
  fixtures: string[];
  /** Whether the signed-in user has connected Jira. */
  jira: { configured: boolean; projectKey?: string; autoFile?: boolean };
  pricing: LlmPricing;
};

export type JiraIssueLink = { key: string; url: string };

/** An open Jira issue loaded at run start. Its text is attacker-influenced data, never instructions. */
/** `fixed`: the issue is Done and the run verifies its fix; false means open (matched, never retested). Absent on runs from before this split, which retested every listed issue. */
export type JiraKnownIssue = { key: string; url: string; summary: string; status: string; details: string; fixed?: boolean };

export type JiraRetestOutcome = "reproduced" | "not_reproduced" | "unverified";

/** What a run wrote back to Jira after it ended. */
export type JiraRunSync = {
  at: number;
  filed: { bugId: number; key: string; url: string }[];
  retested: { key: string; url: string; outcome: JiraRetestOutcome; bugIds: number[] }[];
  /** New findings matched to a known issue at the end of the run, so not filed again. */
  matched: { bugId: number; key: string }[];
  /** Findings left unfiled because of the per-run cap. */
  overCap: number[];
  errors: string[];
};

/** Per-run Jira link chosen in the composer. */
export type JiraRunConfig = {
  retestKnown: boolean;
  autoFile: boolean;
  cloudId?: string;
  reference?: { key: string; summary: string; description: string };
  connectionId?: string;
  baseUrl?: string;
  projectKey?: string;
  issueType?: string;
  /** Only open issues with this label are retested; new issues get it too. */
  label?: string;
  knownIssues?: JiraKnownIssue[];
  loadError?: string;
  sync?: JiraRunSync;
};

export type FindingSummary = Bug & {
  runId: string;
  runPrompt: string;
  runCreatedAt: number;
  runStatus: SessionStatus;
  reportedAt?: number;
};

export type WorkerSummary = {
  /** Response only: a planned agent may never have created its own session. */
  hasSession?: boolean;
  verification?: boolean;
  id: string;
  name: string;
  scope?: string;
  status: SessionStatus | "queued";
  testCases: TestCase[];
  bugs: number;
  summary?: string;
};

export type Session = {
  id: string;
  prompt: string;
  ownerId?: string;
  runOptions?: RunOptions;
  expandedPrompt?: string;
  status: SessionStatus;
  createdAt: number;
  events: SessionEvent[];
  bugs: Bug[];
  videos: string[];
  consoleLogs?: ConsoleEntry[];
  consoleTotal?: number;
  networkLogs?: NetworkEntry[];
  networkTotal?: number;
  summary?: string;
  parentId?: string;
  workerName?: string;
  testCases?: TestCase[];
  workers?: WorkerSummary[];
  reviewStrategy?: boolean;
  memory?: QaMemory;
  strategy?: {
    domain: string;
    questions: string[];
    answers?: string;
    review?: "waiting" | "approved" | "expired";
    reviewUntil?: number;
    exclusions: string[];
  };
  /** Approved assertions retain their identities across reruns; never re-planned. */
  executionPlan?: { kind: "change-impact" | "regression-suite" | "scenario-discovery"; sourceId: string; tests: Pick<TestCase, "id" | "title">[]; discoveryPolicy?: DiscoveryConfig };
  suiteRun?: { suiteId: string; executionId: string; suiteRevision: number };
  /** Runs bounded exploration instead of starting assertion workers. */
  scenarioDiscoveryId?: string;
  /** Disposable inbox of this worker session, if the worker created one. */
  inbox?: WorkerInbox;
  /** Test account supplied with the run, without its password. */
  account?: RunAccount;
  /** Model tokens used by this session's own calls (workers record theirs on their child session). */
  usage?: TokenUsage;
  /** Jira retest and write-back settings and results for a top-level run. */
  jira?: JiraRunConfig;
  /** Frozen copy of the knowledge base the owner attached; the planner and workers use it as the oracle. */
  knowledge?: RunKnowledge;
  /** Owner connection and destination snapshot; later edits never redirect an existing run. */
  slackConnectionId?: string;
  slackConnectionRevision?: string;
  slackChannelId?: string;
  slackEvents?: ("completed" | "failed")[];
  /** Response-only, never stored: tokens used by the run and all of its workers. Set by GET /api/sessions/[id] for top-level runs. */
  runUsage?: TokenUsage;
  /** Response-only, never stored: estimated US dollar cost of `runUsage`; absent when usage or prices are unknown. */
  cost?: number;
};

export type SessionSummary = Pick<Session, "id" | "prompt" | "status" | "createdAt" | "suiteRun" | "scenarioDiscoveryId"> & {
  bugs: number;
  workerCount: number;
  activeWorkers: number;
  lastEventAt: number;
  caseCounts?: CaseCounts;
  /** Tokens used by the run and all of its workers; absent for runs from before usage tracking. */
  usage?: TokenUsage;
  /** Estimated US dollar cost from `usage` and the configured prices; absent when either is unknown. */
  cost?: number;
};
