import type { FixtureUpload } from "./agent";
import { GithubError, fetchPullSnapshot, getGithubPull, validateGithubRepository } from "./github";
import { analyzeRepositoryImpact } from "./impact-graph";
import { buildConnectedImpactPrompt, ImpactSelectionError, reviewImpactExpectations, selectImpactTests } from "./impact-selector";
import { claimImpactLaunch, createImpact, getImpact, impactHistory, releaseImpactLaunch, saveImpact } from "./impact-store";
import { compareImpactRuns } from "./impact-comparison";
import { checkTargetUrl } from "./safety";
import { getOwnedSession } from "./store";
import { RunRequestError, startOwnedRun } from "./run-start";
import type { ImpactDetail } from "./impact-types";

async function deploymentUrl(value: unknown, required = false): Promise<string | undefined> {
  if ((value === undefined || value === "") && !required) return undefined;
  if (typeof value !== "string" || !value.trim()) throw new RunRequestError("A deployment URL is required to execute browser tests.");
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new RunRequestError("Enter a complete HTTP(S) deployment URL."); }
  const checked = await checkTargetUrl(url.href);
  if (!checked.ok) throw new RunRequestError(`Deployment is blocked: ${checked.reason}.`);
  return url.href;
}

export async function analyzeConnectedPull(ownerId: string, input: Record<string, unknown>, signal: AbortSignal) {
  if (typeof input.repository !== "string") throw new RunRequestError("Choose a GitHub repository.");
  validateGithubRepository(input.repository);
  if (typeof input.pullNumber !== "number" || !Number.isSafeInteger(input.pullNumber) || input.pullNumber < 1) throw new RunRequestError("Choose a pull request.");
  if (!process.env.LLM_API_KEY) throw new RunRequestError("Configure LLM_API_KEY to enable semantic change-impact analysis.");
  const applicationUrl = await deploymentUrl(input.applicationUrl);
  const impact = await createImpact(ownerId, input.repository, input.pullNumber);
  if (applicationUrl) impact.applicationOrigin = new URL(applicationUrl).origin;
  try {
    const snapshot = await fetchPullSnapshot(ownerId, impact.repository, impact.pullNumber, signal);
    Object.assign(impact, { title: snapshot.title, url: snapshot.url, headSha: snapshot.headSha, baseSha: snapshot.baseSha, headUrl: snapshot.headUrl ?? applicationUrl, baseUrl: snapshot.baseUrl });
    impact.graph = analyzeRepositoryImpact(snapshot);
    const history = await impactHistory(ownerId, impact.repository, [snapshot.baseUrl, snapshot.headUrl, applicationUrl].filter((url): url is string => !!url));
    const selection = await selectImpactTests(snapshot, impact.graph, history, impact.id, signal, impact.usage);
    impact.summary = selection.summary;
    impact.tests = selection.tests;
    impact.warnings = [...new Set([...snapshot.warnings, ...impact.graph.warnings, ...selection.warnings])];
    impact.status = "ready";
  } catch (error) {
    impact.status = "error";
    impact.error = error instanceof GithubError || error instanceof RunRequestError || error instanceof ImpactSelectionError ? error.message : signal.aborted ? "Analysis timed out or was cancelled. Analyze this pull request again." : "Repository analysis or AI selection failed. Check the server configuration and try again.";
    console.error("Change-impact analysis failed:", impact.id, error instanceof Error ? error.message : "Unknown failure");
  }
  await saveImpact(ownerId, impact);
  return impact;
}

export async function impactDetail(ownerId: string, id: string): Promise<ImpactDetail | null> {
  const impact = await getImpact(ownerId, id);
  if (!impact) return null;
  const [base, head] = await Promise.all([impact.baseRunId ? getOwnedSession(impact.baseRunId, ownerId) : null, impact.headRunId ? getOwnedSession(impact.headRunId, ownerId) : null]);
  return { impact, comparison: impact.compare ? compareImpactRuns(impact, base, head) : null, baseStatus: base?.status, headStatus: head?.status };
}

export async function runConnectedImpact(ownerId: string, id: string, input: Record<string, unknown>, fixtures: FixtureUpload[], signal: AbortSignal) {
  const initial = await getImpact(ownerId, id);
  if (!initial) throw new RunRequestError("Impact analysis not found.", 404);
  if (initial.status !== "ready") throw new RunRequestError("Wait for a successful analysis before starting tests.", 409);
  const selectedIds = input.selectedIds;
  if (!Array.isArray(selectedIds) || !selectedIds.length || selectedIds.some((id) => typeof id !== "string") || new Set(selectedIds).size !== selectedIds.length) throw new RunRequestError("Select at least one distinct impact test.");
  if (typeof input.compare !== "boolean") throw new RunRequestError("Choose whether to run both deployments.");
  const headUrl = await deploymentUrl(input.headUrl ?? initial.headUrl, true);
  const baseUrl = input.compare ? await deploymentUrl(input.baseUrl ?? initial.baseUrl, true) : undefined;
  if (baseUrl && baseUrl === headUrl) throw new RunRequestError("Base and changed deployments must have different URLs.");
  // Validate selections (including mandatory smoke cases) before any state or browser run is created.
  try {
    const tests = reviewImpactExpectations(initial, selectedIds, input.expectations);
    buildConnectedImpactPrompt({ ...initial, tests }, headUrl!, selectedIds, "head");
  } catch (error) {
    throw new RunRequestError(error instanceof Error ? error.message : "The selected test plan is invalid.", initial.headRunId || initial.baseRunId ? 409 : 400);
  }
  await claimImpactLaunch(ownerId, id);
  try {
    const impact = (await getImpact(ownerId, id))!;
    if (impact.headRunId || impact.baseRunId) {
      if (JSON.stringify([...(impact.selectedIds ?? [])].sort()) !== JSON.stringify([...selectedIds].sort()) || impact.compare !== input.compare || impact.headUrl !== headUrl || impact.baseUrl !== baseUrl) throw new RunRequestError("This execution is already fixed to its original tests and deployments. Create a new analysis to change them.", 409);
    }
    const current = await getGithubPull(ownerId, impact.repository, impact.pullNumber, signal);
    if (current.headSha !== impact.headSha || current.baseSha !== impact.baseSha) throw new RunRequestError("The pull request changed after analysis. Analyze the latest revision before running tests.", 409);
    try { impact.tests = reviewImpactExpectations(impact, selectedIds, input.expectations); }
    catch (error) { throw new RunRequestError(error instanceof Error ? error.message : "The reviewed expectations are invalid.", 409); }
    impact.selectedIds = selectedIds;
    impact.compare = input.compare;
    impact.headUrl = headUrl;
    impact.baseUrl = baseUrl;
    await saveImpact(ownerId, impact);
    if (!impact.headRunId) {
      const run = await startOwnedRun(ownerId, { prompt: buildConnectedImpactPrompt(impact, headUrl!, selectedIds, "head"), target: headUrl, credentials: input.credentials, fixtures, executionPlan: { kind: "change-impact", sourceId: impact.id, tests: impact.tests.filter((test) => selectedIds.includes(test.id)).map(({ id, title }) => ({ id, title })) } });
      impact.headRunId = run.id;
      await saveImpact(ownerId, impact);
    }
    if (baseUrl && !impact.baseRunId) {
      const run = await startOwnedRun(ownerId, { prompt: buildConnectedImpactPrompt(impact, baseUrl, selectedIds, "base"), target: baseUrl, credentials: input.credentials, fixtures, executionPlan: { kind: "change-impact", sourceId: impact.id, tests: impact.tests.filter((test) => selectedIds.includes(test.id)).map(({ id, title }) => ({ id, title })) } });
      impact.baseRunId = run.id;
      await saveImpact(ownerId, impact);
    }
    return impact;
  } finally { await releaseImpactLaunch(ownerId, id); }
}
