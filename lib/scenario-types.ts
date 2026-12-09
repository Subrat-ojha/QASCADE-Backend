import type { TokenUsage } from "./types";

export type DiscoveryConfig = {
  targetUrl: string;
  goal: string;
  requirements: string;
  role: string;
  allowedDomains: string[];
  includePaths: string[];
  excludePaths: string[];
  maxActions: number;
  maxStates: number;
  maxMinutes: number;
  maxModelCalls: number;
  maxTokens: number;
  allowLogin: boolean;
  /** Explicitly authorized UI controls, matched by exact accessible label. Never overrides dangerous-action blocks. */
  allowedInteractions: string[];
};
export type DiscoveryAction = { id: string; kind: "navigate" | "click" | "fill"; label: string; url?: string; selector?: string; permitted: boolean; reason?: string };
export type DiscoveryState = { id: string; url: string; title: string; role: string; signature: string; screenshot?: string; observation: string; actions: DiscoveryAction[]; path: string[]; observedAt: number };
export type DiscoveryTransition = { id: string; from: string; to?: string; actionId: string; label: string; status: "executed" | "blocked" | "error"; reason?: string; at: number };
export type ScenarioDefinition = { title: string; preconditions: string; steps: string[]; expectedResult: string; oracle: "observed" | "requirements" | "user"; role: string; evidenceStateIds: string[]; sourceKind: "observed" | "hypothesis"; rationale: string };
export type ScenarioCandidate = ScenarioDefinition & {
  id: string; revision: number; status: "suggested" | "reviewed" | "rejected" | "promoted";
  history: { revision: number; definition: ScenarioDefinition; at: number }[];
  fingerprint: string;
  change: "new" | "unchanged" | "changed";
  previousCandidateId?: string;
  promotion?: { suiteId: string; caseId: string; revision: number };
};
export type ScenarioValidation = { id: string; requestKey: string; sessionId?: string; createdAt: number; status: "starting" | "running" | "complete" | "stopped" | "error"; error?: string; candidates: { id: string; revision: number; definition: ScenarioDefinition }[]; results?: { id: string; status: string; notes: string; evidence: { sessionId: string; workerId: string; caseId: string; bugIds: number[] }[] }[] };
export type ScenarioDiscovery = {
  id: string; sessionId?: string; ownerId: string; revision: number; config: DiscoveryConfig;
  status: "queued" | "running" | "complete" | "stopped" | "error";
  completeness?: "frontier_exhausted" | "budget_limited" | "blocked" | "cancelled";
  stopReason?: string; createdAt: number; updatedAt: number;
  states: DiscoveryState[]; transitions: DiscoveryTransition[]; candidates: ScenarioCandidate[];
  blockers: string[]; actionsTaken: number; modelCalls: number; usage: TokenUsage;
  validations: ScenarioValidation[]; previousDiscoveryId?: string; notObservedCandidateIds: string[];
};
export type DiscoverySummary = Pick<ScenarioDiscovery, "id" | "sessionId" | "revision" | "status" | "completeness" | "stopReason" | "createdAt" | "updatedAt" | "previousDiscoveryId"> & { targetUrl: string; goal: string; role: string; stateCount: number; candidateCount: number; actionsTaken: number };
export type DiscoveryDetail = { discovery: ScenarioDiscovery };
