import type { RunAccount, RunOptions, TestCase } from "./types";

export const MAX_SUITE_CASES = 40;
export type SuiteCaseSource = { sessionId: string; workerId: string; caseId: string; title: string; notes: string };
export type RegressionCase = {
  id: string;
  title: string;
  preconditions: string;
  steps: string[];
  expectedResult: string;
  tags: string[];
  enabled: boolean;
  source?: SuiteCaseSource;
  discoverySource?: { discoveryId: string; candidateId: string; revision: number; validationSessionId?: string };
};
export type SuiteFixture = { name: string; size: number; blob: string };
export type RegressionSuite = {
  id: string;
  name: string;
  description: string;
  tags: string[];
  targetUrl: string;
  options: RunOptions;
  cases: RegressionCase[];
  fixtures: SuiteFixture[];
  revision: number;
  createdAt: number;
  updatedAt: number;
  archived: boolean;
};
export type SuiteSchedule = { intervalMinutes: number; nextRunAt: number; lastAttemptAt?: number; lastExecutionId?: string; lastError?: string };
export type SuiteCaseResult = {
  id: string;
  title: string;
  status: TestCase["status"] | "not_recorded" | "inconclusive";
  notes: string[];
  evidence: { sessionId: string; workerId: string; caseId: string; bugIds: number[]; visualCheckpoint?: string }[];
};
export type SuiteResult = { status: "running" | "passed" | "failed" | "blocked" | "incomplete"; cases: SuiteCaseResult[]; passed: number; failed: number; blocked: number; unverified: number };
export type SuiteExecution = {
  id: string;
  suiteId: string;
  suiteRevision: number;
  createdAt: number;
  trigger: "manual" | "schedule" | "ci" | "retry";
  status: "starting" | "running" | "complete" | "stopped" | "error";
  targetUrl: string;
  snapshot: { name: string; description: string; cases: RegressionCase[]; fixtures: SuiteFixture[]; totalEnabled: number };
  sessionId?: string;
  retryOf?: string;
  error?: string;
  result?: SuiteResult;
};
export type SuiteSummary = Pick<RegressionSuite, "id" | "name" | "description" | "tags" | "targetUrl" | "revision" | "updatedAt" | "archived"> & { caseCount: number; enabledCount: number };
export type SuiteExecutionSummary = Omit<SuiteExecution, "snapshot" | "result"> & { caseCount: number; result?: SuiteResult["status"] };
export type SuiteDetail = { suite: RegressionSuite; account: RunAccount | null; schedule: SuiteSchedule | null; ciEnabled: boolean; executions: SuiteExecutionSummary[] };
