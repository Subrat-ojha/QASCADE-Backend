import path from "node:path";
import { connection } from "next/server";
import { getRuntimeDefaults, startSession, type FixtureUpload } from "@/lib/agent";
import { requireUser, unauthorized } from "@/lib/auth/guard";
import { assertCredentialsKey, parseCredentials } from "@/lib/credentials";
import { checkTargetUrl } from "@/lib/safety";
import { getUserUsage, listSessions } from "@/lib/store";
import { targetUrls } from "@/lib/targets";
import type { RunCredentials, RunOptions } from "@/lib/types";

const MAX_FIXTURES = 5;
const MAX_FIXTURE_BYTES = 10 * 1024 * 1024;

function fail(error: string, status = 400) {
  return Response.json({ error }, { status });
}

export async function GET() {
  await connection();
  const user = await requireUser();
  if (!user) return unauthorized();
  return Response.json(await listSessions(user.id));
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const contentType = request.headers.get("content-type") ?? "";
  let prompt: unknown;
  let suppliedOptions: unknown;
  let suppliedCredentials: unknown;
  const fixtures: FixtureUpload[] = [];

  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try { form = await request.formData(); }
    catch { return fail("The upload could not be read. Try again."); }
    prompt = form.get("prompt");
    const rawOptions = form.get("options");
    if (typeof rawOptions === "string" && rawOptions.trim()) {
      try { suppliedOptions = JSON.parse(rawOptions); }
      catch { return fail("Run options must be valid JSON."); }
    }
    const rawCredentials = form.get("credentials");
    if (typeof rawCredentials === "string" && rawCredentials.trim()) {
      try { suppliedCredentials = JSON.parse(rawCredentials); }
      catch { return fail("Test account details must be valid JSON."); }
    }
    for (const [key, value] of form.entries()) {
      if (key !== "fixtures" || !(value instanceof File)) continue;
      if (fixtures.length >= MAX_FIXTURES) return fail(`At most ${MAX_FIXTURES} fixture files can be attached.`);
      if (value.size > MAX_FIXTURE_BYTES) return fail(`Fixture ${value.name} exceeds the 10 MiB limit.`);
      const name = path.basename(value.name);
      if (!name || name.startsWith(".")) return fail("Fixture file names must be plain names.");
      fixtures.push({ name, data: Buffer.from(await value.arrayBuffer()) });
    }
  } else {
    let body: unknown;
    try { body = await request.json(); }
    catch { return fail("Request body must be a JSON object."); }
    if (body === null || typeof body !== "object" || Array.isArray(body)) return fail("Request body must be a JSON object.");
    const record = body as Record<string, unknown>;
    prompt = record.prompt;
    suppliedOptions = record.options;
    suppliedCredentials = record.credentials;
  }

  if (typeof prompt !== "string" || !prompt.trim()) return fail("Enter what you want tested.");
  const targets = targetUrls(prompt.trim());
  if (!targets.length) return fail("Add the site URL you want tested.");
  for (const target of targets) {
    const checked = await checkTargetUrl(target);
    if (!checked.ok) return fail(`Target ${target} is blocked: ${checked.reason}.`);
  }

  let credentials: RunCredentials | null;
  try {
    credentials = parseCredentials(suppliedCredentials);
    if (credentials) assertCredentialsKey();
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Test account details are invalid.");
  }
  if (credentials?.loginUrl) {
    const checked = await checkTargetUrl(credentials.loginUrl);
    if (!checked.ok) return fail(`Login page ${credentials.loginUrl} is blocked: ${checked.reason}.`);
  }

  const options: RunOptions = {};
  if (suppliedOptions !== undefined) {
    if (suppliedOptions === null || typeof suppliedOptions !== "object" || Object.getPrototypeOf(suppliedOptions) !== Object.prototype) {
      return fail("Options must be a plain JSON object.");
    }
    const { bounds } = getRuntimeDefaults();
    for (const [key, value] of Object.entries(suppliedOptions)) {
      if (!Object.hasOwn(bounds, key)) return fail("Unknown run option. Use maxWorkers, concurrency, or maxSteps.");
      const name = key as keyof RunOptions;
      if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value < 1 || value > bounds[name]) {
        return fail(`${name} must be an integer from 1 to ${bounds[name]}.`);
      }
      options[name] = value;
    }
  }

  if (!process.env.LLM_API_KEY) return fail("LLM_API_KEY is not set. Add it to the server environment and restart.");

  const maxRunsPerDay = Math.max(1, Number(process.env.MAX_RUNS_PER_DAY) || 10);
  const maxActiveRuns = Math.max(1, Number(process.env.MAX_ACTIVE_RUNS) || 2);
  const maxWorkers = Math.max(1, Number(process.env.MAX_WORKERS_PER_USER) || 4);
  const maxSteps = Math.max(1, Number(process.env.MAX_STEPS_PER_RUN) || 80);
  const usage = await getUserUsage(user.id);
  if (usage.runsToday >= maxRunsPerDay) return fail(`Daily run limit reached (${maxRunsPerDay}). Try again later.`, 429);
  if (usage.activeRuns >= maxActiveRuns) return fail(`You already have ${maxActiveRuns} active runs. Wait for one to finish.`, 429);

  options.maxWorkers = Math.min(options.maxWorkers ?? maxWorkers, maxWorkers);
  options.maxSteps = Math.min(options.maxSteps ?? maxSteps, maxSteps);
  options.concurrency = Math.min(options.concurrency ?? 2, 8);

  try {
    const session = await startSession(prompt.trim(), user.id, options, fixtures, credentials);
    return Response.json({ id: session.id });
  } catch (error) {
    console.error("Failed to start session:", error);
    return Response.json({ error: "Unable to start the run. Check the server logs and try again." }, { status: 500 });
  }
}
