import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CaseProgressStrip } from "./case-progress-strip";
import type { TestCase } from "@/lib/types";

function render(statuses: TestCase["status"][]) {
  return renderToStaticMarkup(createElement(CaseProgressStrip, { cases: statuses.map((status, index) => ({ id: `T${index}`, title: `Check ${index}`, status })) }));
}

test("mixed case outcomes count failures, blockers and skipped cases as resolved, not as passes", () => {
  const html = render(["passed", "failed", "blocked", "not_applicable", "running", "pending"]);
  assert.match(html, /role="progressbar"/);
  assert.match(html, /aria-valuenow="67"/);
  assert.match(html, /aria-valuetext="4 of 6 cases resolved; 1 passed, 1 failed, 1 blocked, 1 skipped, 1 running, 1 pending"/);
  for (const status of ["passed", "failed", "blocked", "skipped \/ not applicable", "running", "pending"]) assert.ok(html.includes(`— ${status}`));
});

test("empty and in-progress runs never imply completed or passed tests", () => {
  for (const statuses of [[], ["pending", "running"]] as TestCase["status"][][]) {
    const html = render(statuses);
    assert.match(html, /aria-valuenow="0"/);
    assert.ok(html.includes(`0 of ${statuses.length} cases resolved; 0 passed`));
    assert.ok(!html.includes("NaN"));
  }
});

test("a fully failed run shows completion without claiming any passes", () => {
  const html = render(["failed", "failed", "failed", "failed"]);
  assert.match(html, /aria-valuenow="100"/);
  assert.match(html, /4 of 4 cases resolved; 0 passed, 4 failed/);
});

test("cases sharing an ID across workers retain their separate outcome descriptions", () => {
  const html = renderToStaticMarkup(createElement(CaseProgressStrip, { cases: [{ id: "T1", title: "First worker", status: "passed" }, { id: "T1", title: "Second worker", status: "failed" }] }));
  assert.ok(html.includes("T1: First worker — passed"));
  assert.ok(html.includes("T1: Second worker — failed"));
  assert.match(html, /2 of 2 cases resolved; 1 passed, 1 failed/);
});
