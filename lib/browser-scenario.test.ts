import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { Browser } from "./browser";
import type { DiscoveryConfig } from "./scenario-types";

test("scenario validation enforces action, redirect, excluded-path and request policy in its actual browser", async () => {
  const previousPrivate = process.env.ALLOW_PRIVATE_TARGETS;
  process.env.ALLOW_PRIVATE_TARGETS = "true";
  let writes = 0;
  let excluded = 0;
  const server = createServer((request, response) => {
    if (request.method === "POST") { writes++; response.end("write"); return; }
    if (request.url === "/redirect") { response.writeHead(302, { Location: "/excluded" }); response.end(); return; }
    if (request.url === "/excluded") excluded++;
    response.setHeader("Content-Type", "text/html");
    response.end('<title>Safe fixture</title><a href="/catalog">Catalog</a><button onclick="fetch(\'/api/change\',{method:\'POST\'})">Delete record</button><button role="tab" onclick="document.querySelector(\'#panel\').textContent=\'Details observed\';fetch(\'/api/change\',{method:\'POST\'})">Details</button><div id="panel">Overview observed</div>');
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const targetUrl = `http://127.0.0.1:${address.port}`;
  const config: DiscoveryConfig = { targetUrl, goal: "Inspect", requirements: "", role: "visitor", allowedDomains: [new URL(targetUrl).host], includePaths: [], excludePaths: ["/excluded"], allowedInteractions: ["Delete record"], maxActions: 8, maxStates: 8, maxMinutes: 1, maxModelCalls: 1, maxTokens: 4000, allowLogin: false };
  const dir = await mkdtemp(path.join(os.tmpdir(), "scenario-validation-browser-"));
  // Safety configuration is captured on module import, after this isolated fixture opts into local targets.
  const { Browser } = await import("./browser");
  let browser: Browser | undefined;
  try {
    browser = await Browser.launch(dir, () => {}, new AbortController().signal, config);
    await browser.navigate(targetUrl);
    const snapshot = await browser.snapshot();
    const refFor = (label: string) => {
      const line = snapshot.split("\n").find((line) => line.includes(`"${label}"`));
      const ref = line?.match(/\[ref=([^\]]+)\]/)?.[1];
      assert.ok(ref, `Missing accessible ref for ${label}`);
      return ref;
    };
    await assert.rejects(() => browser!.click(refFor("Delete record")), /blocked/);
    await assert.rejects(() => browser!.navigate("https://example.com/"), /blocked/);
    await assert.rejects(() => browser!.navigate(`${targetUrl}/excluded`), /blocked/);
    await assert.rejects(() => browser!.press("Enter"), /blocks keyboard/);
    await browser.click(refFor("Details"));
    assert.match(await browser.snapshot(), /Details observed/);
    assert.equal(writes, 0, "A semantic control cannot bypass the write request backstop");
    await assert.rejects(() => browser!.navigate(`${targetUrl}/redirect`));
    assert.equal(excluded, 0, "Redirected excluded destinations must never be requested");
  } finally {
    await browser?.close();
    await rm(dir, { recursive: true, force: true });
    const closed = Promise.withResolvers<void>();
    server.close(() => closed.resolve());
    await closed.promise;
    if (previousPrivate === undefined) delete process.env.ALLOW_PRIVATE_TARGETS; else process.env.ALLOW_PRIVATE_TARGETS = previousPrivate;
  }
});
