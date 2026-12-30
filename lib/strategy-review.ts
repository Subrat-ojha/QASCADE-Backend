import { setTimeout as delay } from "node:timers/promises";
import { query } from "./db";
import type { Session } from "./types";

export async function approveStrategy(run: Session, ownerId: string, answers: unknown) {
  if (run.parentId || run.status !== "running" || run.strategy?.review !== "waiting" || !run.strategy.reviewUntil) return false;
  if (!Array.isArray(answers) || answers.length !== run.strategy.questions.length || answers.some(answer => typeof answer !== "string" || answer.length > 500)) {
    throw new RangeError("Provide one answer per question (up to 500 characters each), or leave it blank.");
  }
  const text = answers.flatMap((answer, index) => answer.trim() ? [`${index + 1}. ${answer.trim().replace(/\s+/g, " ")}`] : []).join("\n");
  const result = await query(`update qa_sessions set strategy_approval = $3
    where id = $1 and owner_id = $2 and parent_id is null and status = 'running' and not cancel_requested
      and strategy_approval is null and payload->'strategy'->>'review' = 'waiting'
      and (payload->'strategy'->>'reviewUntil')::bigint = $4::bigint and now() < to_timestamp($4::bigint / 1000.0)`,
    [run.id, ownerId, text, run.strategy.reviewUntil]);
  return result.rowCount === 1;
}

export async function awaitStrategyApproval(run: Session, signal: AbortSignal) {
  const strategy = run.strategy!;
  for (;;) {
    signal.throwIfAborted();
    const { rows } = await query<{ strategy_approval: string | null }>("select strategy_approval from qa_sessions where id = $1 and owner_id = $2 and status = 'running' and not cancel_requested", [run.id, run.ownerId]);
    if (!rows.length) throw new Error("This run is no longer available for approval.");
    if (rows[0].strategy_approval !== null) {
      strategy.answers = rows[0].strategy_approval;
      strategy.review = "approved";
      return;
    }
    if (Date.now() >= strategy.reviewUntil!) {
      strategy.review = "expired";
      throw new Error("Strategy approval expired. No specialist testing was started. Reuse the brief to try again.");
    }
    await delay(2000, undefined, { signal });
  }
}
