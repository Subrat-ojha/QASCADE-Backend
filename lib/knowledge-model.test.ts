import assert from "node:assert/strict";
import test from "node:test";
import { importKnowledgeFiles, KnowledgeError, knowledgeBlock, normalizeKnowledge, parseRequirementTable, renderKnowledge, runKnowledgeSnapshot } from "./knowledge-model";

const input = (extra: Record<string, unknown> = {}) => ({
  name: "  Brightleaf   Home ",
  appUrl: "brightleaf.example.com",
  description: "Small online store.",
  sections: { businessRules: "Free delivery on orders of 50.00 or more.", roles: "" },
  requirements: [
    { id: "REQ-CHK-001", text: "A valid discount code reduces the subtotal.", source: "PRD 2.1", status: "approved", priority: "high" },
    { id: "REQ-CHK-002", text: "Checkout with an empty cart is blocked." },
  ],
  ...extra,
});

test("knowledge is validated into a revisioned record and stale editors cannot overwrite it", () => {
  const first = normalizeKnowledge(input(), null, "a".repeat(32), 1000);
  assert.equal(first.name, "Brightleaf Home");
  assert.equal(first.appUrl, "https://brightleaf.example.com/");
  assert.equal(first.revision, 1);
  assert.deepEqual(first.requirements[1], { id: "REQ-CHK-002", text: "Checkout with an empty cart is blocked.", source: "", status: "draft", priority: "medium" });
  assert.equal(first.sections.workflows, "");

  const second = normalizeKnowledge({ ...input({ name: "Brightleaf" }), revision: 1 }, first, first.id, 2000);
  assert.equal(second.revision, 2);
  assert.equal(second.createdAt, 1000);
  assert.equal(second.updatedAt, 2000);
  assert.throws(() => normalizeKnowledge({ ...input(), revision: 1 }, second, first.id), (error: unknown) => error instanceof KnowledgeError && error.status === 409);
});

test("invalid, duplicate, secret-bearing or oversized knowledge is refused with a clear reason", () => {
  const refuses = (value: unknown, pattern: RegExp) => assert.throws(() => normalizeKnowledge(value, null, "b".repeat(32)), (error: unknown) => error instanceof KnowledgeError && pattern.test(error.message));
  refuses(input({ name: " " }), /name/);
  refuses(input({ requirements: [{ id: "REQ-1", text: "a" }, { id: "req-1", text: "b" }] }), /more than once/);
  refuses(input({ requirements: [{ id: "1 bad id", text: "a" }] }), /must start with a letter/);
  refuses(input({ requirements: [{ id: "REQ-1", text: "" }] }), /needs a description/);
  refuses(input({ sections: { unknown: "x" } }), /Unknown knowledge section/);
  refuses(input({ sections: { testData: "Use token ghp_abcdefghijklmnopqrstuvwxyz0123456789" } }), /password or access token/);
  refuses(input({ appUrl: "ftp://files.example.com" }), /http\(s\)/);
  const big = "x".repeat(11_000);
  refuses(input({ sections: { overview: big, workflows: big, businessRules: big } }), /too large to give to the agents/);
  // A password rule is a business rule, not a secret.
  assert.equal(normalizeKnowledge(input({ sections: { businessRules: "Password: at least 8 characters, one digit." } }), null, "c".repeat(32)).sections.businessRules, "Password: at least 8 characters, one digit.");
});

test("agents receive the register and only the filled sections, fenced and framed as the run owner's oracle", () => {
  const knowledge = normalizeKnowledge(input(), null, "d".repeat(32));
  const text = renderKnowledge(knowledge);
  assert.match(text, /^# Brightleaf Home \(revision 1\)/);
  assert.match(text, /- \[REQ-CHK-001\] \(approved, high priority\) A valid discount code reduces the subtotal\. \(source: PRD 2\.1\)/);
  assert.match(text, /## Business rules\nFree delivery/);
  assert.doesNotMatch(text, /## Roles and permissions/);

  const run = runKnowledgeSnapshot(knowledge);
  assert.deepEqual(run.requirementIds, ["REQ-CHK-001", "REQ-CHK-002"]);
  const plan = knowledgeBlock(run, "plan");
  assert.match(plan, /\[REQ-CHK-001\] Discount code/);
  assert.match(plan, /never permits purchases/);
  assert.match(plan, /<<<KNOWLEDGE BASE\n# Brightleaf Home[\s\S]*\nKNOWLEDGE BASE>>>$/);
  assert.match(knowledgeBlock(run, "worker"), /Expected behaviour not specified in the knowledge base/);
  assert.equal(knowledgeBlock(undefined, "worker"), "");
});

test("a knowledge folder of Markdown files maps onto sections and the requirements register", () => {
  const result = importKnowledgeFiles([
    { name: "knowledge/application-map.md", text: "# Application Map\n\nInsurance operations UI." },
    { name: "knowledge/business-rules.md", text: "# Business Rules\n- Required fields are validated." },
    { name: "knowledge/role-permission-matrix.md", text: "# Role Permission Matrix\n| Action | Admin |\n|---|---|\n| Register | Yes |" },
    { name: "knowledge/requirements.md", text: "# Requirements Register\n\n| ID | Requirement | Source | Status | Priority |\n|----|-------------|--------|--------|----------|\n| REQ-CLM-001 | A Case Maker can submit a claim. | Product owner (TBC) | DRAFT | High |\n| REQ-WF-002 | Only an Approver can approve; `approval` before assessment is blocked. | workflow-map.md | APPROVED | Medium |\n\n## Open questions (block confirmation of defects)\n- Exact payable formula.\n- Valid ranges per claim type.\n" },
    { name: "knowledge/governance-and-evidence.md", text: "# Governance\nHuman review." },
    { name: "knowledge/glossary.md", text: "# Glossary\nFNOL: first notice of loss." },
    { name: "knowledge/diagram.png", text: "" },
  ]);
  assert.equal(result.sections.overview, "Insurance operations UI.");
  assert.equal(result.sections.businessRules, "- Required fields are validated.");
  assert.match(result.sections.roles ?? "", /^\| Action \| Admin \|/);
  assert.equal(result.sections.openQuestions, "- Exact payable formula.\n- Valid ranges per claim type.");
  assert.equal(result.sections.qaNotes, "### glossary.md\nFNOL: first notice of loss.");
  assert.deepEqual(result.requirements, [
    { id: "REQ-CLM-001", text: "A Case Maker can submit a claim.", source: "Product owner (TBC)", status: "draft", priority: "high" },
    { id: "REQ-WF-002", text: "Only an Approver can approve; `approval` before assessment is blocked.", source: "workflow-map.md", status: "approved", priority: "medium" },
  ]);
  assert.deepEqual(result.skipped.sort(), ["diagram.png", "governance-and-evidence.md"]);
  assert.equal(result.imported.length, 5);
  assert.deepEqual(parseRequirementTable("no table here"), []);
});
