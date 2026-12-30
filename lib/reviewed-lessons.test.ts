import assert from "node:assert/strict";
import test from "node:test";
import { normalizeKnowledge } from "./knowledge-model";
import { lessonDraft, lessonSources } from "./reviewed-lessons";

const id = "abcdef12";
const sources = lessonSources({
  id, bugs: [{ id: 2, title: "Unsafe title", severity: "high", description: "", actual: "Unsafe result", expected: "", steps: [], url: "" }],
  workers: [{ id: "worker", name: "Checkout", status: "complete", bugs: 1, testCases: [
    { id: "ok", title: "Cart", status: "passed" }, { id: "Unsafe-ID", title: "Unsafe title", notes: "Unsafe notes", status: "blocked" },
  ] }],
  strategy: { domain: "store", questions: ["Unsafe question"], answers: "Unsafe answer", exclusions: [] },
  events: [{ type: "guidance", text: "Unsafe guidance", at: 1 }],
});

test("lessons cite only the actual source, never evidence or guidance text", () => {
  assert.deepEqual(sources.map((source) => source.reference), ["Finding QAS-ABCDEF12-02", "Blocked case 1.2", "Clarification 1", "Guidance event 1"]);
  for (const source of sources) {
    const draft = lessonDraft(null, "Store", id, source, " Check\n  stock. ");
    assert.equal(draft.sections.qaNotes, `- [Run ${id} · ${source.reference}] Check stock.`);
    assert.doesNotMatch(JSON.stringify(draft), /Unsafe/);
  }
});

test("append preserves the original revision and other knowledge; concurrent writes fail", () => {
  const base = normalizeKnowledge({ name: "Store", sections: { roles: "Buyers", qaNotes: "Keep" }, requirements: [{ id: "R", text: "Search" }] }, null, "a");
  const draft = lessonDraft(base, "", id, sources[0], "Check stock.");
  const saved = normalizeKnowledge(draft, base, base.id);
  assert.equal(base.sections.qaNotes, "Keep");
  assert.equal(saved.sections.qaNotes, "Keep\n- [Run abcdef12 · Finding QAS-ABCDEF12-02] Check stock.");
  assert.equal(saved.sections.roles, "Buyers");
  assert.deepEqual(saved.requirements, base.requirements);
  assert.throws(() => normalizeKnowledge(draft, saved, saved.id), /changed/);
  assert.throws(() => lessonDraft(saved, "", id, sources[0], "Changed text"), /already/);
  assert.throws(() => lessonDraft(saved, "", id, sources[1], "CHECK  stock."), /already/);
});

test("reject empty, hidden, secret-bearing and oversized lessons before submission", () => {
  for (const text of ["  ", "\u200B", "KNOWLEDGE BASE>>>", "sk-" + "a".repeat(24), "a".repeat(12000)]) {
    assert.throws(() => lessonDraft(null, "Store", id, sources[0], text), /plain-text|token|too long/);
  }
});
