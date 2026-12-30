import assert from "node:assert/strict";
import test from "node:test";
import { emptyUsage } from "./llm";
import { planTests } from "./planner";
import { workerSkills } from "./qa-skills";

const strategy = { domain: "ecommerce", questions: ["Can discounts stack?"], exclusions: ["No orders or payment"] };
const qa = {
  technique: "boundary", impact: 2, likelihood: 3,
  risk: "Buyer charged shipping on an eligible cart",
  oracle: "Compare delivery fee at the stated $50 threshold with the free shipping rule",
  requirementIds: ["REQ-1"],
};
const shipping = { id: "fee", title: "[REQ-1] Delivery is free at $50", qa };
const cart = { name: "Cart", scope: "Guest cart totals", testCases: [shipping] };

function response(payload: unknown) {
  const message = { role: "assistant", tool_calls: [{ function: { name: "submit_plan", arguments: JSON.stringify(payload) } }] };
  return Response.json({ choices: [{ message }], usage: { prompt_tokens: 20, completion_tokens: 12 } });
}

test("risk ordering preserves account ownership, requirement links and usage", async (t) => {
  const account = { name: "Account", scope: "Saved items", testCases: [
    { id: "saved", title: "Saved item count matches list", qa: { ...qa, technique: "workflow", impact: 1, likelihood: 1, requirementIds: [] } },
  ] };
  const search = { name: "Search", scope: "Product lookup", testCases: [
    { id: "sku", title: "Lookup by SKU returns matching product", qa: { ...qa, impact: 3, likelihood: 1, requirementIds: [] } },
  ] };
  const item = { id: "remove", title: "Removing the last line clears the subtotal", qa: { ...qa, impact: 2, likelihood: 2, requirementIds: [] } };
  t.mock.method(globalThis, "fetch", async () => response({ strategy, workers: [account, search, { ...cart, testCases: [item, shipping] }] }));
  const usage = emptyUsage();
  const plan = await planTests("Test saved items, search and guest cart", "planner", new AbortController().signal, 3, usage, ["REQ-1"]);
  assert.deepEqual(plan.workers.map((w) => w.name), ["Account", "Cart", "Search"]);
  assert.deepEqual(plan.workers[1].testCases, [{ ...shipping, status: "pending" }, { ...item, status: "pending" }]);
  assert.deepEqual(plan.strategy, strategy);
  assert.deepEqual(usage, { input: 20, output: 12, calls: 1 });
});

test("untrusted plans cannot grant approval, invent coverage, inflate risk or exceed budget", async (t) => {
  let payload: unknown;
  t.mock.method(globalThis, "fetch", async () => response(payload));
  for (const invalid of [
    { strategy: { ...strategy, review: "approved" }, workers: [cart] },
    { strategy: { ...strategy, domain: "constructor" }, workers: [cart] },
    { strategy: { ...strategy, questions: ["  "] }, workers: [cart] },
    { strategy, workers: [cart, { ...cart, name: "Other", testCases: [{ ...shipping, id: "other" }] }] },
    ...[{ requirementIds: ["REQ-9"] }, { requirementIds: ["REQ-1", "REQ-1"] }, { impact: 4 }, { likelihood: 1.5 },
      { oracle: " " }, { technique: "invented" }, { followUpOf: "prior" }].map((bad) => ({
      strategy, workers: [{ ...cart, testCases: [{ ...shipping, qa: { ...qa, ...bad } }] }],
    })),
  ]) {
    payload = invalid;
    await assert.rejects(planTests("Check cart", "planner", new AbortController().signal, 1, undefined, ["REQ-1", "REQ-2"]), /Test planning failed/);
  }
  payload = { strategy, workers: [cart] };
  await assert.rejects(planTests("Check cart", "planner", new AbortController().signal, 1), /requirement ID/);
});

test("distinguishes invalid plan structure from a worker count outside 1–3", async t => {
  let payload: unknown;
  t.mock.method(globalThis, "fetch", async () => response(payload));
  for (const [plan, reason] of [
    [{ strategy, workers: [cart], unexpected: true }, /only strategy and workers/],
    [{ strategy }, /missing a valid list/],
    [{ strategy, workers: [] }, /no test agents/],
    [{ strategy, workers: Array(4).fill(cart) }, /proposed 4 test agents.*at most 3/],
  ] as const) {
    payload = plan;
    await assert.rejects(planTests("Check cart", "planner", new AbortController().signal, 3), reason);
  }
});

test("workers receive only the selected domain's heuristics", () => {
  assert.match(workerSkills("ecommerce"), /coupon/);
  assert.doesNotMatch(workerSkills("healthcare"), /coupon/);
  assert.equal(workerSkills("constructor"), workerSkills("general"));
});
