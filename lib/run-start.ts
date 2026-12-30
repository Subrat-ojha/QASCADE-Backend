import { getRuntimeDefaults, startSession, type FixtureUpload } from "./agent";
import { assertCredentialsKey, parseCredentials } from "./credentials";
import { isJiraLabel } from "./jira";
import { jiraConnection } from "./jira-connection";
import { jiraMcp } from "./jira-mcp";
import { KnowledgeError, knowledgeForRun } from "./knowledge-service";
import { IntegrationError } from "./integrations";
import { checkTargetUrl } from "./safety";
import { getUserUsage } from "./store";
import { targetUrls } from "./targets";
import { recallMemory } from "./qa-memory";
import type { JiraRunConfig, RunOptions, Session } from "./types";

export class RunRequestError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** Common policy for composer and repository-driven runs. Auth is enforced by each caller. */
export async function startOwnedRun(ownerId: string, input: {
  prompt: unknown; options?: unknown; credentials?: unknown; jira?: unknown; knowledgeBaseId?: unknown; fixtures?: FixtureUpload[]; executionPlan?: Session["executionPlan"]; suiteRun?: Session["suiteRun"]; target?: string; scenarioDiscoveryId?: string;
  reviewStrategy?: unknown;
  useMemory?: unknown;
}) {
  if (typeof input.prompt !== "string" || !input.prompt.trim()) throw new RunRequestError("Enter what you want tested.");
  const prompt = input.prompt.trim();
  if (input.reviewStrategy !== undefined && typeof input.reviewStrategy !== "boolean") throw new RunRequestError("Strategy review must be true or false.");
  if (input.reviewStrategy && (input.executionPlan || input.scenarioDiscoveryId)) throw new RunRequestError("Strategy review is only available for exploratory runs.");
  if (input.useMemory !== undefined && typeof input.useMemory !== "boolean") throw new RunRequestError("QA memory must be true or false.");
  if (input.useMemory && (input.executionPlan || input.scenarioDiscoveryId || input.suiteRun)) throw new RunRequestError("QA memory is only available for exploratory runs.");
  const targets = input.target ? [input.target] : targetUrls(prompt);
  if (!targets.length) throw new RunRequestError("Add the site URL you want tested.");
  for (const target of targets) {
    const checked = await checkTargetUrl(target);
    if (!checked.ok) throw new RunRequestError(`Target ${target} is blocked: ${checked.reason}.`);
  }
  let credentials;
  try {
    credentials = parseCredentials(input.credentials);
    if (credentials) assertCredentialsKey();
  } catch (error) {
    throw new RunRequestError(error instanceof Error ? error.message : "Test account details are invalid.");
  }
  if (credentials?.loginUrl) {
    const checked = await checkTargetUrl(credentials.loginUrl);
    if (!checked.ok) throw new RunRequestError(`Login page ${credentials.loginUrl} is blocked: ${checked.reason}.`);
  }
  const options: RunOptions = {};
  if (input.options !== undefined) {
    if (input.options === null || typeof input.options !== "object" || Object.getPrototypeOf(input.options) !== Object.prototype) throw new RunRequestError("Options must be a plain JSON object.");
    const { bounds } = getRuntimeDefaults();
    for (const [key, value] of Object.entries(input.options)) {
      if (!Object.hasOwn(bounds, key)) throw new RunRequestError("Unknown run option. Use maxWorkers, concurrency, or maxSteps.");
      const name = key as keyof RunOptions;
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > bounds[name]) throw new RunRequestError(`${name} must be an integer from 1 to ${bounds[name]}.`);
      options[name] = value;
    }
  }
  const knowledge = await parseKnowledge(ownerId, input.knowledgeBaseId);
  if (!process.env.LLM_API_KEY) throw new RunRequestError("LLM_API_KEY is not set. Add it to the server environment and restart.");
  const maxRunsPerDay = Math.max(1, Number(process.env.MAX_RUNS_PER_DAY) || 10);
  const maxActiveRuns = Math.max(1, Number(process.env.MAX_ACTIVE_RUNS) || 2);
  const maxWorkers = Math.max(1, Number(process.env.MAX_WORKERS_PER_USER) || 4);
  const maxSteps = Math.max(1, Number(process.env.MAX_STEPS_PER_RUN) || 80);
  const usage = await getUserUsage(ownerId);
  if (usage.runsToday >= maxRunsPerDay) throw new RunRequestError(`Daily run limit reached (${maxRunsPerDay}). Try again later.`, 429);
  if (usage.activeRuns >= maxActiveRuns) throw new RunRequestError(`You already have ${maxActiveRuns} active runs. Wait for one to finish.`, 429);
  const jira = await parseJiraOptions(ownerId, input.jira);
  options.maxWorkers = Math.min(options.maxWorkers ?? maxWorkers, maxWorkers);
  options.maxSteps = Math.min(options.maxSteps ?? maxSteps, maxSteps);
  options.concurrency = Math.min(options.concurrency ?? 2, 8);
  const memory = input.useMemory ? await recallMemory(ownerId, prompt, knowledge?.id, jira) : undefined;
  if (input.useMemory && !memory) throw new RunRequestError("QA memory requires a single site origin. Remove other sites or turn off QA memory.");
  return startSession(prompt, ownerId, options, input.fixtures ?? [], credentials, input.executionPlan, input.suiteRun, input.scenarioDiscoveryId, jira, knowledge, input.reviewStrategy, memory);
}

/** An owned knowledge base ID, frozen into the run; empty or missing means none. */
async function parseKnowledge(ownerId: string, value: unknown) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new RunRequestError("The knowledge base must be given by its ID.");
  try { return await knowledgeForRun(ownerId, value); }
  catch (error) {
    if (error instanceof KnowledgeError) throw new RunRequestError(error.status === 404 ? "The selected knowledge base no longer exists. Choose another one." : error.message, error.status);
    throw error;
  }
}

/** A ticket reference by itself never opts a run into Jira writes. */
async function parseJiraOptions(ownerId: string, value: unknown): Promise<JiraRunConfig | undefined> {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) throw new RunRequestError("Jira options must be a plain JSON object.");
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !["retestKnown", "autoFile", "label", "issueKey"].includes(key))) throw new RunRequestError("Unknown Jira option. Use retestKnown, autoFile, label or issueKey.");
  const issueKey = typeof record.issueKey === "string" ? record.issueKey.trim().toUpperCase() : "";
  if (record.issueKey !== undefined && !/^[A-Z][A-Z0-9_]{0,49}-[1-9]\d{0,15}$/.test(issueKey)) throw new RunRequestError("Enter a Jira ticket key such as QA-123.");
  if ((record.retestKnown !== undefined && typeof record.retestKnown !== "boolean") || (record.autoFile !== undefined && typeof record.autoFile !== "boolean")) throw new RunRequestError("Jira retestKnown and autoFile must be true or false.");
  const retestKnown = record.retestKnown === true;
  // A submitted Jira object is opt-in; a missing object never enables the integration.
  if (!issueKey && !retestKnown && record.autoFile === false) return undefined;
  let connection;
  try { connection = await jiraConnection.getJiraConfig({ ownerId }); }
  catch (error) {
    throw new RunRequestError(error instanceof IntegrationError ? error.message : "Could not load your Jira connection.", error instanceof IntegrationError ? error.status : 500);
  }
  const autoFile = record.autoFile === undefined ? !issueKey && connection.autoFile : record.autoFile === true;
  if (!issueKey && !retestKnown && !autoFile) return undefined;
  const label = typeof record.label === "string" ? record.label.trim() : "";
  if (record.label !== undefined && typeof record.label !== "string") throw new RunRequestError("The Jira label must be text.");
  if (label && !isJiraLabel(label)) throw new RunRequestError("Jira labels may contain only letters, digits, dot, dash and underscore (no spaces).");
  const { connectionId, cloudId, baseUrl, projectKey, issueType } = connection;
  const jira: JiraRunConfig = { retestKnown, autoFile, ...(label && { label }), connectionId, cloudId, baseUrl, projectKey, issueType };
  if (issueKey) {
    if (!issueKey.startsWith(`${projectKey}-`)) throw new RunRequestError(`Choose a ticket in the connected Jira project (${projectKey}).`);
    try { jira.reference = await jiraMcp.getIssue(ownerId, cloudId, projectKey, issueKey); }
    catch (error) {
      throw new RunRequestError(error instanceof IntegrationError ? error.message : "Could not load the Jira MCP ticket.", error instanceof IntegrationError ? error.status : 502);
    }
  }
  return jira;
}
