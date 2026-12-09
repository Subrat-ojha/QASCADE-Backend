import assert from "node:assert/strict";
import test from "node:test";
import { analyzeRepositoryImpact } from "./impact-graph";
import type { PullSnapshot, RepositorySource } from "./impact-types";

function snapshot(changed: string, sources: Record<string, string>, extra: Partial<PullSnapshot> = {}): PullSnapshot {
  return {
    repository: "acme/site", number: 1, title: "Update behavior", body: "", url: "https://github.com/acme/site/pull/1", baseSha: "base", headSha: "head",
    files: [{ path: changed, status: "modified", additions: 1, deletions: 1 }],
    sources: Object.entries(sources).flatMap(([path, content]) => ([{ path, content, revision: "base" }, { path, content, revision: "head" }] as RepositorySource[])), warnings: [], ...extra,
  };
}

test("reverse transitive imports and reexports give a concrete changed-to-consumer path despite cycles", () => {
  const graph = analyzeRepositoryImpact(snapshot("src/value.ts", {
    "src/value.ts": 'export const value = 2; import "./page";',
    "src/index.ts": 'export { value } from "./value.js";',
    "src/page.tsx": 'import { value } from "./index"; export default value;',
    "src/unrelated.ts": "export const untouched = true;",
  }));
  assert.deepEqual(graph.affectedFiles, [
    { path: "src/index.ts", via: ["src/value.ts", "src/index.ts"] },
    { path: "src/page.tsx", via: ["src/value.ts", "src/index.ts", "src/page.tsx"] },
  ]);
  assert.ok(graph.warnings.some((warning) => warning.includes("not browser runtime coverage")));
});

test("JSONC path aliases, baseUrl and directory indices resolve without executing configuration", () => {
  const graph = analyzeRepositoryImpact(snapshot("src/cart/index.ts", {
    "tsconfig.json": '{ // supported JSONC\n "compilerOptions": {"baseUrl":".","paths":{"@/*":["src/*"]}}, }',
    "src/cart/index.ts": "export const total = 1;",
    "src/view.ts": 'import { total } from "@/cart";',
    "src/other.ts": 'export * from "src/cart";',
  }));
  assert.deepEqual(graph.affectedFiles.map((file) => file.path), ["src/other.ts", "src/view.ts"]);
  assert.ok(!graph.warnings.some((warning) => warning.includes("Unresolved")));
});

test("literal dynamic imports and require resolve while computed imports warn instead of guessing", () => {
  const graph = analyzeRepositoryImpact(snapshot("feature.ts", {
    "feature.ts": "export const feature = true;",
    "dynamic.ts": 'const load = () => import("./feature");',
    "common.cjs": 'const feature = require("./feature");',
    "computed.ts": 'const moduleName = "feature"; import(`./${moduleName}`); require(moduleName);',
  }));
  assert.deepEqual(graph.affectedFiles.map((file) => file.path), ["common.cjs", "dynamic.ts"]);
  assert.ok(graph.warnings.some((warning) => warning.includes("Computed import: computed.ts")));
});

test("base and head graph union retains deleted consumers and both sides of a rename", () => {
  const graph = analyzeRepositoryImpact(snapshot("new.ts", {}, {
    files: [
      { path: "new.ts", previousPath: "old.ts", status: "renamed", additions: 1, deletions: 1 },
      { path: "deleted.ts", status: "removed", additions: 0, deletions: 1 },
    ],
    sources: [
      { path: "old.ts", content: "export const value = 1;", revision: "base" },
      { path: "deleted.ts", content: "export const gone = 1;", revision: "base" },
      { path: "legacy.ts", content: 'import "./old"; import "./deleted";', revision: "base" },
      { path: "new.ts", content: "export const value = 2;", revision: "head" },
      { path: "current.ts", content: 'import "./new";', revision: "head" },
    ],
  }));
  assert.deepEqual(graph.changedFiles, ["deleted.ts", "new.ts", "old.ts"]);
  assert.deepEqual(graph.affectedFiles, [
    { path: "current.ts", via: ["new.ts", "current.ts"] },
    { path: "legacy.ts", via: ["deleted.ts", "legacy.ts"] },
  ]);
  assert.ok(!graph.warnings.some((warning) => warning.includes("source missing")));
});

test("workspace package names and conditional exports connect local package consumers", () => {
  const graph = analyzeRepositoryImpact(snapshot("packages/math/src/value.ts", {
    "package.json": '{"workspaces":["packages/*"],"dependencies":{"react":"*"}}',
    "packages/math/package.json": '{"name":"@acme/math","exports":{"./value":{"import":"./src/value.ts","require":"./src/value.ts"}}}',
    "packages/math/src/value.ts": "export const value = 1;",
    "apps/web/page.ts": 'import { value } from "@acme/math/value"; import React from "react";',
  }));
  assert.deepEqual(graph.affectedFiles.map((file) => file.path), ["apps/web/page.ts"]);
  assert.ok(!graph.warnings.some((warning) => warning.includes("Unresolved")));
});

test("missing changed source, unresolved local alias and unsupported language remain explicit gaps", () => {
  const graph = analyzeRepositoryImpact(snapshot("missing.ts", {
    "consumer.ts": 'import "@/missing"; import "./absent";',
  }, { files: [{ path: "missing.ts", status: "modified", additions: 1, deletions: 1 }, { path: "handler.py", status: "modified", additions: 1, deletions: 1 }] }));
  assert.ok(graph.warnings.some((warning) => warning.includes("source missing for changed file missing.ts")));
  assert.ok(graph.warnings.some((warning) => warning.includes("Unresolved local import: consumer.ts -> @/missing")));
  assert.ok(graph.warnings.some((warning) => warning.includes("Unsupported language: handler.py")));
  assert.deepEqual(graph.affectedFiles, []);
});

test("deep dependency traversal is bounded and reports incomplete coverage rather than silently dropping consumers", () => {
  const sources: Record<string, string> = { "m0.ts": "export const value = 0;" };
  for (let index = 1; index <= 132; index++) sources[`m${index}.ts`] = `export * from "./m${index - 1}";`;
  const graph = analyzeRepositoryImpact(snapshot("m0.ts", sources));
  assert.ok(graph.affectedFiles.some((file) => file.path === "m128.ts"));
  assert.ok(!graph.affectedFiles.some((file) => file.path === "m129.ts"));
  assert.ok(graph.warnings.some((warning) => warning.includes("traversal depth bound")));
});

test("inherited paths keep their declaring directory while child paths without baseUrl use the child directory", () => {
  const graph = analyzeRepositoryImpact(snapshot("apps/web/src/value.ts", {
    "configs/tsconfig.base.json": '{"compilerOptions":{"paths":{"@shared/*":["../shared/*"]}}}',
    "tsconfig.json": '{"extends":"./configs/tsconfig.base.json"}',
    "apps/web/tsconfig.json": '{"extends":"../../configs/tsconfig.base.json","compilerOptions":{"paths":{"~/*":["src/*"]}}}',
    "apps/web/src/value.ts": "export const value = true;",
    "apps/web/page.ts": 'import "~/value";',
    "shared/value.ts": "export const value = false;",
    "root.ts": 'import "@shared/value";',
  }));
  assert.deepEqual(graph.affectedFiles.map((file) => file.path), ["apps/web/page.ts"]);
  assert.ok(!graph.warnings.some((warning) => warning.includes("Unresolved")));
});
