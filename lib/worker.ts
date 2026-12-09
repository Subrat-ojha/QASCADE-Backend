import os from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { runSessionJob } from "./agent";
import { closePool } from "./db";
import { dispatchDueSuites } from "./suite-automation";
import {
  claimJob,
  completeJob,
  endRun,
  getSession,
  heartbeatJob,
  jobCancelRequested,
  markSessionError,
  registerRun,
} from "./store";

const WORKER_ID = process.env.WORKER_ID || `${os.hostname()}:${process.pid}`;
const POLL_MS = Math.max(250, Number(process.env.WORKER_POLL_MS) || 1000);

export async function startWorker() {
  let stopping = false;
  let active: AbortController | null = null;
  const schedulerAbort = new AbortController();
  const shutdown = () => {
    stopping = true;
    active?.abort();
    schedulerAbort.abort();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  let scheduling: Promise<void> | null = null;
  const dispatchSchedules = () => {
    if (stopping || scheduling) return;
    scheduling = dispatchDueSuites(schedulerAbort.signal)
      .catch((error) => { if (!schedulerAbort.signal.aborted) console.error(`[worker ${WORKER_ID}] suite scheduler failed`, error); })
      .finally(() => { scheduling = null; });
  };
  const scheduleTimer = setInterval(dispatchSchedules, 30_000);
  dispatchSchedules();

  console.log(`[worker ${WORKER_ID}] waiting for jobs`);
  while (!stopping) {
    let job;
    try {
      job = await claimJob(WORKER_ID);
    } catch (error) {
      console.error(`[worker ${WORKER_ID}] could not claim a job`, error);
      await delay(2000);
      continue;
    }
    if (!job) {
      await delay(POLL_MS);
      continue;
    }

    console.log(`[worker ${WORKER_ID}] claimed ${job.session_id}`);
    const session = await getSession(job.session_id).catch(() => null);
    if (!session) {
      await completeJob(job.id, "error", "Session not found.");
      continue;
    }

    const abort = registerRun(session);
    active = abort;
    const heartbeat = setInterval(() => {
      void heartbeatJob(job.id).catch((error) => console.error(`[worker ${WORKER_ID}] heartbeat failed`, error));
    }, 5000);
    const cancellation = setInterval(() => {
      void jobCancelRequested(job.id).then((requested) => { if (requested) abort.abort(); }).catch(() => {});
    }, 1000);

    try {
      await runSessionJob(job.session_id, abort.signal);
      const done = await getSession(job.session_id).catch(() => null);
      const status = done?.status === "complete" ? "complete" : done?.status === "stopped" ? "cancelled" : "error";
      await completeJob(job.id, status, status === "error" ? done?.summary ?? "Run ended with an error." : undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[worker ${WORKER_ID}] ${job.session_id} failed`, error);
      await markSessionError(job.session_id, `Worker error: ${message}`).catch(() => {});
      await completeJob(job.id, "error", message);
    } finally {
      clearInterval(heartbeat);
      clearInterval(cancellation);
      endRun(job.session_id);
      active = null;
    }
  }
  clearInterval(scheduleTimer);
  schedulerAbort.abort();
  await scheduling;
  process.off("SIGINT", shutdown);
  process.off("SIGTERM", shutdown);

  console.log(`[worker ${WORKER_ID}] stopped`);
  await closePool();
}
