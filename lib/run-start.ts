import { getRuntimeDefaults, startSession, type FixtureUpload } from "./agent";
import { assertCredentialsKey, parseCredentials } from "./credentials";
import { isJiraLabel } from "./jira";
import { jiraConnection } from "./jira-connection";
import { KnowledgeError, knowledgeForRun } from "./knowledge-service";
import { IntegrationError } from "./integrations";
import { checkTargetUrl } from "./safety";
import { getUserUsage } from "./store";
import { targetUrls } from "./targets";
import type { JiraRunConfig, RunOptions, Session } from "./types";

export class RunRequestError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** Common policy for composer and repository-driven runs. Auth is enforced by each caller. */
export async function startOwnedRun(ownerId: string, input: {
  prompt: unknown; options?: unknown; credentials?: unknown; jira?: unknown; knowledgeBaseId?: unknown; fixtures?: FixtureUpload[]; executionPlan?: Session["executionPlan"]; suiteRun?: Session["suiteRun"]; target?: string; scenarioDiscoveryId?: string;
}) {
  if (typeof input.prompt !== "string" || !input.prompt.trim()) throw new RunRequestError("Enter what you want tested.");
  const prompt = input.prompt.trim();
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
  const jira = await parseJiraOptions(ownerId, input.jira);
  const knowledge = await parseKnowledge(ownerId, input.knowledgeBaseId);
  if (!process.env.LLM_API_KEY) throw new RunRequestError("LLM_API_KEY is not set. Add it to the server environment and restart.");
  const maxRunsPerDay = Math.max(1, Number(process.env.MAX_RUNS_PER_DAY) || 10);
  const maxActiveRuns = Math.max(1, Number(process.env.MAX_ACTIVE_RUNS) || 2);
  const maxWorkers = Math.max(1, Number(process.env.MAX_WORKERS_PER_USER) || 4);
  const maxSteps = Math.max(1, Number(process.env.MAX_STEPS_PER_RUN) || 80);
  const usage = await getUserUsage(ownerId);
  if (usage.runsToday >= maxRunsPerDay) throw new RunRequestError(`Daily run limit reached (${maxRunsPerDay}). Try again later.`, 429);
  if (usage.activeRuns >= maxActiveRuns) throw new RunRequestError(`You already have ${maxActiveRuns} active runs. Wait for one to finish.`, 429);
  options.maxWorkers = Math.min(options.maxWorkers ?? maxWorkers, maxWorkers);
  options.maxSteps = Math.min(options.maxSteps ?? maxSteps, maxSteps);
  options.concurrency = Math.min(options.concurrency ?? 2, 8);
  return startSession(prompt, ownerId, options, input.fixtures ?? [], credentials, input.executionPlan, input.suiteRun, input.scenarioDiscoveryId, jira, knowledge);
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

/** { retestKnown?: boolean, autoFile?: boolean, label?: string }; both flags false means no Jira link. */
async function parseJiraOptions(ownerId: string, value: unknown): Promise<JiraRunConfig | undefined> {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) throw new RunRequestError("Jira options must be a plain JSON object.");
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !["retestKnown", "autoFile", "label"].includes(key))) throw new RunRequestError("Unknown Jira option. Use retestKnown, autoFile or label.");
  if ((record.retestKnown !== undefined && typeof record.retestKnown !== "boolean") || (record.autoFile !== undefined && typeof record.autoFile !== "boolean")) throw new RunRequestError("Jira retestKnown and autoFile must be true or false.");
  const retestKnown = record.retestKnown === true;
  // A submitted Jira object is opt-in; a missing object never enables the integration.
  if (record.retestKnown !== true && record.autoFile === false) return undefined;
  let connection;
  try { connection = await jiraConnection.getJiraConfig({ ownerId }); }
  catch (error) {
    throw new RunRequestError(error instanceof IntegrationError ? error.message : "Could not load your Jira connection.", error instanceof IntegrationError ? error.status : 500);
  }
  const autoFile = record.autoFile === undefined ? connection.autoFile : record.autoFile === true;
  if (!retestKnown && !autoFile) return undefined;
  const label = typeof record.label === "string" ? record.label.trim() : "";
  if (record.label !== undefined && typeof record.label !== "string") throw new RunRequestError("The Jira label must be text.");
  if (label && !isJiraLabel(label)) throw new RunRequestError("Jira labels may contain only letters, digits, dot, dash and underscore (no spaces).");
  return { retestKnown, autoFile, ...(label && { label }), connectionId: connection.connectionId, baseUrl: connection.baseUrl, projectKey: connection.projectKey, issueType: connection.issueType };
}
