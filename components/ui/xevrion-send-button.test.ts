import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SendButton } from "./xevrion-send-button";

function render(status: "idle" | "sending" | "sent", disabled = false) {
  return renderToStaticMarkup(createElement(SendButton, { status, disabled, type: "submit", iconOnly: true, label: "Send testing request" }));
}

test("idle submit honors the composer's disabled state and does not announce success", () => {
  const enabled = render("idle");
  assert.match(enabled, /type="submit"/);
  assert.match(enabled, /aria-label="Send testing request"/);
  assert.doesNotMatch(enabled, /disabled=""/);
  assert.doesNotMatch(enabled, /aria-busy="true"/);
  assert.doesNotMatch(enabled, />Sent</);
  assert.match(render("idle", true), /disabled=""/);
});

test("pending requests cannot be resubmitted or announced as sent", () => {
  const pending = render("sending");
  assert.match(pending, /disabled=""/);
  assert.match(pending, /aria-busy="true"/);
  assert.match(pending, />Sending request</);
  assert.doesNotMatch(pending, />Sent</);
});

test("only a confirmed sent state announces success; returning idle allows retry", () => {
  const sent = render("sent");
  assert.match(sent, /disabled=""/);
  assert.match(sent, />Sent</);
  assert.doesNotMatch(sent, /aria-busy="true"/);
  const retry = render("idle");
  assert.doesNotMatch(retry, /disabled=""/);
  assert.doesNotMatch(retry, />Sent</);
});
