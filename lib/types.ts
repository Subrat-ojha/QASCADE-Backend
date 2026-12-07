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
  notes?: string;
  bugIds?: number[];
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
};

export type SessionEvent = { at: number; workerId?: string; workerName?: string } & (
  | { type: "message"; text: string }
  | { type: "step"; label: string; ok: boolean; detail?: string; screenshot?: string }
  | { type: "bug"; bugId: number }
  | { type: "error"; text: string }
);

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

export type RuntimeInfo = {
  configured: boolean;
  browser: "Chromium";
  vision: boolean;
  defaults: Required<RunOptions>;
  bounds: { maxWorkers: number; concurrency: number; maxSteps: number };
  fixtures: string[];
};

export type FindingSummary = Bug & {
  runId: string;
  runPrompt: string;
  runCreatedAt: number;
  runStatus: SessionStatus;
  reportedAt?: number;
};

export type WorkerSummary = {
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
};

export type SessionSummary = Pick<Session, "id" | "prompt" | "status" | "createdAt"> & {
  bugs: number;
  workerCount: number;
  activeWorkers: number;
  lastEventAt: number;
  caseCounts?: CaseCounts;
};
