import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BugReplay } from "./bug-replay";
import type { Bug, Session } from "@/lib/types";

const bug: Bug = {
  id: 1, title: "Footer link does not navigate", severity: "low", description: "",
  steps: [], expected: "Navigate", actual: "No navigation", url: "https://example.com",
  replay: { kind: "reproduction", segments: [{ video: "video-1.webm", start: 1, end: 3 }] },
};
const session = { id: "parent-run", status: "complete", videos: ["video-1.webm"] } as Session;
const render = (finding = bug, source = session) => renderToStaticMarkup(createElement(BugReplay, { bug: finding, session: source }));

function assertLoading(html: string, message: RegExp) {
  assert.match(html, /role="status"/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, message);
  assert.doesNotMatch(html, /<video|Download clip/);
}

test("a focused reproduction shows progress before its clip URL is ready", () => {
  assertLoading(render(), /Preparing the bug-only reproduction clip/);
});

test("loading a worker recording and waiting for cleanup have honest progress messages", () => {
  assertLoading(render({ ...bug, sourceSessionId: "worker-run" }), /Loading the source agent recording/);
  assertLoading(render(bug, { ...session, status: "running" }), /still testing/);
});

test("missing or invalid reproduction evidence is terminal, not an endless loader", () => {
  for (const finding of [
    { ...bug, replay: undefined },
    { ...bug, replay: { kind: "reproduction" as const, segments: [{ video: "missing.webm", start: 1, end: 3 }] } },
  ]) {
    const html = render(finding);
    assert.match(html, /No focused reproduction clip is available/);
    assert.doesNotMatch(html, /aria-busy="true"|<video|Download clip/);
  }
});
