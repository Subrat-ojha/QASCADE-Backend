import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { deleteRunCredentials, loadRunCredentials } from "./credentials";
import { exploreScenarios } from "./scenario-explorer";
import { loadScenarioDiscovery, saveExploration } from "./scenario-service";
import { discoveryRedactor } from "./scenario-policy";
import { endRun, saveSession, sessionDir } from "./store";
import type { ScenarioDiscovery } from "./scenario-types";
import type { Session } from "./types";

/** Discovery consumes a normal metered job, but never starts assertion workers. */
export async function runScenarioDiscovery(session: Session, signal: AbortSignal): Promise<void> {
  let discovery: ScenarioDiscovery | null = null;
  let redact = (value: string) => value;
  try {
    discovery = await loadScenarioDiscovery(session.scenarioDiscoveryId!);
    if (!discovery || discovery.ownerId !== session.ownerId || discovery.sessionId && discovery.sessionId !== session.id) throw new Error("The discovery job does not belong to this run.");
    discovery.sessionId = session.id;
    if (discovery.status === "stopped") {
      session.status = "stopped";
      return;
    }
    const credentials = session.account ? await loadRunCredentials(session.id) : null;
    if (session.account && !credentials) throw new Error("The test account expired before discovery started. Start a new discovery and supply it again.");
    redact = discoveryRedactor(credentials);
    discovery.config.maxActions = Math.min(discovery.config.maxActions, session.runOptions?.maxSteps ?? 80);
    const dir = sessionDir(session.id);
    await mkdir(dir, { recursive: true });
    session.events.push({ at: Date.now(), type: "message", text: "Exploring application states and proposing scenarios. Discovery is not a test verdict." });
    await saveSession(session);
    discovery = await exploreScenarios(discovery, {
      signal, credentials, dir,
      onUpdate: async (update) => {
        discovery = update;
        await saveExploration(update);
        session.usage = { ...update.usage };
        session.summary = `${update.states.length} observed states · ${update.transitions.filter((transition) => transition.status === "executed").length} executed transitions · ${update.candidates.length} candidate scenarios. ${update.stopReason ?? "Exploration in progress."}`;
        await saveSession(session);
      },
    });
    session.status = discovery.status === "stopped" ? "stopped" : discovery.status === "error" ? "error" : "complete";
  } catch (error) {
    const message = redact(error instanceof Error ? error.message : String(error));
    session.status = signal.aborted ? "stopped" : "error";
    session.summary = message;
    session.events.push({ at: Date.now(), type: "error", text: message });
    if (discovery && discovery.ownerId === session.ownerId) {
      discovery.status = session.status;
      discovery.completeness = signal.aborted ? "cancelled" : "blocked";
      discovery.stopReason = message;
      discovery.updatedAt = Date.now();
    }
  } finally {
    try {
      if (discovery && discovery.ownerId === session.ownerId) {
        await mkdir(sessionDir(session.id), { recursive: true });
        await saveExploration(discovery);
        session.usage = { ...discovery.usage };
        session.summary = `${discovery.states.length} observed states · ${discovery.candidates.length} candidate scenarios. ${discovery.stopReason ?? "Discovery ended."}`;
        const lines = ["# Scenario discovery", "", `Status: ${discovery.status}`, `Scope completeness: ${discovery.completeness ?? "unknown"}`, "", session.summary, "", "## Candidate scenarios (not test verdicts)", ...discovery.candidates.flatMap((candidate) => ["", `### ${candidate.id}: ${candidate.title}`, `Source: ${candidate.sourceKind}; oracle: ${candidate.oracle}; review: ${candidate.status}`, ...candidate.steps.map((step, index) => `${index + 1}. ${step}`), `Expected: ${candidate.expectedResult}`]), "", "## Blockers", ...discovery.blockers.map((blocker) => `- ${blocker}`)];
        await writeFile(path.join(sessionDir(session.id), "report.md"), redact(lines.join("\n")));
      }
    } catch (error) {
      session.status = "error";
      session.events.push({ at: Date.now(), type: "error", text: `Could not finalize discovery evidence: ${redact(error instanceof Error ? error.message : String(error))}` });
    }
    try {
      await deleteRunCredentials(session.id);
    } catch {
      session.status = "error";
      session.events.push({ at: Date.now(), type: "error", text: "Could not delete the discovery test account after the run." });
    }
    try {
      await saveSession(session);
    } catch (error) {
      console.error("Could not save the completed discovery run", redact(error instanceof Error ? error.message : String(error)));
    } finally {
      endRun(session.id);
    }
  }
}
