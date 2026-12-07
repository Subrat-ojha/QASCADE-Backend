import assert from "node:assert/strict";
import test from "node:test";
import { targetUrls } from "./targets";

test("recognizes the reported bare-domain request without a separate URL field", () => {
  assert.deepEqual(targetUrls("can yo do end to end testing on example.com"), ["https://example.com/"]);
});

test("preserves explicit URLs and strips sentence punctuation", () => {
  assert.deepEqual(targetUrls("Run an end-to-end test on https://example.com/."), ["https://example.com/"]);
  assert.deepEqual(targetUrls("Test (https://example.com/editor?draft=1#preview)."), ["https://example.com/editor?draft=1#preview"]);
});

test("keeps distinct targets for clarification and deduplicates equivalent URLs", () => {
  assert.deepEqual(targetUrls("Test example.com or shop.example.net"), ["https://example.com/", "https://shop.example.net/"]);
  assert.deepEqual(targetUrls("Test example.com and https://example.com/"), ["https://example.com/"]);
});

test("does not mistake email addresses, ordinary text or unsupported protocols for targets", () => {
  assert.deepEqual(targetUrls("Sign in as qa@example.com and test the login"), []);
  assert.deepEqual(targetUrls("Please test the document builder"), []);
  assert.deepEqual(targetUrls("Use ftp://example.com or javascript:alert(1)"), []);
  assert.deepEqual(targetUrls("https://user:password@example.com"), []);
});

test("supports local test servers and explicit HTTP", () => {
  assert.deepEqual(targetUrls("Test localhost:3198/login"), ["http://localhost:3198/login"]);
  assert.deepEqual(targetUrls("Test http://127.0.0.1:3198/"), ["http://127.0.0.1:3198/"]);
});
