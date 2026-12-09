import assert from "node:assert/strict";
import test from "node:test";
import { chat, emptyUsage } from "./llm";

test("bounded discovery requests retain session identity and account for provider usage", async () => {
  const previous = globalThis.fetch;
  const captured: { body: Record<string, unknown>; headers: Headers }[] = [];
  globalThis.fetch = async (_input, init) => {
    captured.push({ body: JSON.parse(String(init?.body)), headers: new Headers(init?.headers) });
    return Response.json({ choices: [{ message: { role: "assistant", content: "Observed candidate" } }], usage: { prompt_tokens: 40, completion_tokens: 8 } });
  };
  try {
    const usage = emptyUsage();
    const result = await chat([{ role: "user", content: "Propose from observed states only" }], [], "bounded-discovery", new AbortController().signal, usage, { maxTokens: 64 });
    assert.equal(captured[0].body.max_tokens, 64);
    assert.equal(captured[0].headers.get("x-opencode-session"), "ses_bounded-discovery");
    assert.deepEqual(usage, { input: 40, output: 8, calls: 1 });
    assert.equal(result.content, "Observed candidate");
    await chat([{ role: "user", content: "Existing caller" }], [], "existing", new AbortController().signal);
    assert.equal(Object.hasOwn(captured[1].body, "max_tokens"), false);
  } finally {
    globalThis.fetch = previous;
  }
});
