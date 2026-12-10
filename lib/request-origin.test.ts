import assert from "node:assert/strict";
import test from "node:test";
import { isSameOriginRequest } from "./request-origin";

const env = (values: Record<string, string> = {}): NodeJS.ProcessEnv => ({ NODE_ENV: "test", ...values });

test("mutations accept the browser origin and configured public APP_URL across Docker port mapping", () => {
  const request = new Request("http://localhost:3000/api/regression-suites", {
    method: "POST",
    headers: { origin: "http://localhost:3211", "sec-fetch-site": "same-origin" },
  });
  assert.equal(isSameOriginRequest(request, env({ APP_URL: "http://localhost:3211" })), true);
  assert.equal(isSameOriginRequest(request, env()), false);
});

test("mutations reject foreign origins, cross-site fetches and invalid APP_URL values", () => {
  const foreign = new Request("http://localhost:3000/api/regression-suites", {
    method: "POST",
    headers: { origin: "https://evil.example", "sec-fetch-site": "same-origin" },
  });
  assert.equal(isSameOriginRequest(foreign, env({ APP_URL: "http://localhost:3211" })), false);
  const crossSite = new Request("http://localhost:3211/api/regression-suites", {
    method: "POST",
    headers: { origin: "http://localhost:3211", "sec-fetch-site": "cross-site" },
  });
  assert.equal(isSameOriginRequest(crossSite, env({ APP_URL: "http://localhost:3211" })), false);
  const direct = new Request("http://localhost:3000/api/regression-suites", {
    method: "POST",
    headers: { origin: "http://localhost:3211" },
  });
  for (const APP_URL of ["not a URL", "javascript:alert(1)", "http://user:pass@localhost:3211"]) {
    assert.equal(isSameOriginRequest(direct, env({ APP_URL })), false);
  }
});

test("requests without an Origin header remain accepted when not cross-site", () => {
  assert.equal(isSameOriginRequest(new Request("http://localhost:3000/api/regression-suites", { method: "POST" }), env()), true);
});
