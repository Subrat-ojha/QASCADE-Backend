import { getRuntimeDefaults, startSession, type FixtureUpload } from "./agent";
import { assertCredentialsKey, parseCredentials } from "./credentials";
import { checkTargetUrl } from "./safety";
import { getUserUsage } from "./store";
import { targetUrls } from "./targets";
import type { RunOptions, Session } from "./types";

export class RunRequestError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** Common policy for composer and repository-driven runs. Auth is enforced by each caller. */
export async function startOwnedRun(ownerId: string, input: {
  prompt: unknown; options?: unknown; credentials?: unknown; fixtures?: FixtureUpload[]; executionPlan?: Session["executionPlan"]; suiteRun?: Session["suiteRun"]; target?: string; scenarioDiscoveryId?: string;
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
  return startSession(prompt, ownerId, options, input.fixtures ?? [], credentials, input.executionPlan, input.suiteRun, input.scenarioDiscoveryId);
}
