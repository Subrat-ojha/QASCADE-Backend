import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type pg from "pg";
import type { Session } from "./types";

test("approval precedes exploration, and a separate browser rechecks the original finding", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "qa-workflow-"));
  const server = createServer((_, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end("<h1>Cart unavailable</h1>");
  }).listen(0, "127.0.0.1");
  const runtime = globalThis as typeof globalThis & { __qaPool?: pg.Pool };
  const pool = runtime.__qaPool;
  const env = { DATA_DIR: root, RUNNER_MODE: "queue", ALLOW_PRIVATE_TARGETS: "true", LLM_VISION: "false", HEADLESS: "true" };
  const previous = { ...process.env };
  t.after(async () => {
    server.close();
    runtime.__qaPool = pool;
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
    await rm(root, { recursive: true, force: true });
  });
  Object.assign(process.env, env);
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/`;
  let run: Session = { id: "cart", ownerId: "owner", prompt: `${url} Check that the cart opens`, status: "running", createdAt: Date.now(), events: [], bugs: [], videos: [], workers: [], reviewStrategy: true, runOptions: { maxWorkers: 2, maxSteps: 10 } };
  const { approveStrategy, awaitStrategyApproval } = await import("./strategy-review");
  let approval: string | null = null;
  runtime.__qaPool = { query: async (sql: string, values: unknown[]) => {
    if (sql.startsWith("select payload")) return { rows: [{ payload: structuredClone(run), status: run.status, owner_id: run.ownerId }] };
    if (sql.startsWith("insert into qa_sessions") && values[0] === run.id) run = JSON.parse(String(values[12]));
    if (sql.startsWith("update qa_sessions set strategy_approval")) {
      approval = String(values[2]);
      return { rowCount: 1 };
    }
    if (sql.startsWith("select strategy_approval")) {
      if (run.strategy?.review === "waiting" && approval === null) {
        assert.equal(run.workers![0].status, "queued");
        await assert.rejects(approveStrategy(run, "owner", []), RangeError);
        await approveStrategy(run, "owner", ["Guests allowed", ""]);
      }
      return { rows: [{ strategy_approval: approval }] };
    }
    return { rows: [] };
  } } as unknown as pg.Pool;
  const strategy = { domain: "ecommerce", questions: ["Guest cart?", "Saved cart?"], exclusions: ["Orders"] };
  const expired = { ...run, strategy: { ...strategy, reviewUntil: 1 } };
  await assert.rejects(awaitStrategyApproval(expired, new AbortController().signal), /expired/);
  const qa = { technique: "workflow", risk: "No checkout", impact: 3, likelihood: 2, oracle: "Cart opens", requirementIds: [] };
  const script: [string, object][][] = [
    [["submit_plan", { strategy, workers: [] }]],
    [["submit_plan", { strategy, workers: [{ name: "Cart", scope: "Open cart", testCases: [{ id: "cart", title: "Cart opens", qa }] }] }]],
    [["begin_reproduction", {}], ["navigate", { url }]],
    [["report_bug", { title: "Cart unavailable", severity: "high", description: "Cart will not open", steps: ["Open cart"], expected: "Cart", actual: "Cart unavailable" }], ["record_test", { id: "cart", status: "failed", notes: "Unavailable", bug_ids: [1] }], ["investigate", { case_id: "cart", title: "Retry opens cart", observation: "Unavailable", oracle: "Cart opens on retry" }]],
    [["navigate", { url }]],
    [["record_test", { id: "follow_1", status: "failed", notes: "Retry unavailable", bug_ids: [1] }], ["finish", { summary: "Cart failed" }]],
    [["record_verification", { bug_id: 1, status: "reproduced", notes: "Premature" }]],
    [["begin_reproduction", {}], ["navigate", { url }]],
    [["record_verification", { bug_id: 1, status: "reproduced", notes: "Cart unavailable on fresh visit" }], ["finish", { summary: "Reproduced" }]],
  ];
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const actions = calls++ === 0 ? [] : script.shift();
    if (!actions) return new Response("Unexpected turn", { status: 400 });
    if (calls === 3) assert.match(body.messages[1].content, /assigned no test agents/);
    if (calls > 3) assert.match(body.messages[1].content, /1\. Guests allowed/);
    const message = actions.length ? { role: "assistant", tool_calls: actions.map(([name, args], i) => ({ id: `${calls}-${i}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) } : { role: "assistant", content: "Check cart availability" };
    return Response.json({ choices: [{ message }] });
  });
  const { runSessionJob } = await import("./agent");
  await runSessionJob(run.id, new AbortController().signal);
  assert.equal(run.status, "complete", JSON.stringify(run.events.filter(event => event.type === "error")));
  const traces = run.events.filter(event => event.type === "trace");
  assert.ok(traces.some(event => event.phase === "planning" && event.text.includes("First plan rejected")));
  assert.ok(traces.some(event => event.workerName === "Cart" && event.text.includes("workflow") && event.detail?.includes("shopping journeys")));
  assert.ok(run.events.some(event => event.type === "step" && event.detail?.includes("Why: No checkout") && event.detail.includes("Agent notes: Unavailable")));
  assert.ok(!traces.some(event => event.workerName === "Independent verification" && event.detail?.includes("shopping journeys")));
  assert.ok(traces.some(event => event.phase === "model" && event.status === "completed" && event.usage === undefined));
  assert.equal(traces.at(-1)?.status, "completed");
  assert.equal(run.strategy?.answers, "1. Guests allowed");
  assert.equal(run.workers![0].testCases[1].qa?.followUpOf, "cart");
  const finding = run.bugs[0];
  assert.notEqual(finding.sourceSessionId, finding.verification?.workerId);
  assert.equal(finding.verification?.notes, "Cart unavailable on fresh visit");
  assert.equal(finding.verification.status, "reproduced");
  assert.ok((await readFile(path.join(root, "sessions", finding.verification.workerId, finding.verification.screenshot!))).length);
  assert.match(await readFile(path.join(root, "sessions", run.id, "report.md"), "utf8"), /Release advice/);
});
