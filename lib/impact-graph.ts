import { posix as path } from "node:path";
import { builtinModules } from "node:module";
import ts from "typescript";
import type { DependencyImpact, PullSnapshot } from "./impact-types";

const CODE = /\.(?:[cm]?[jt]sx?)$/i;
const EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"];
const MAX_SOURCES = 10_000;
const MAX_EDGES = 100_000;
const MAX_BYTES = 24_000_000;
const normalize = (value: string) => path.normalize(value.replaceAll("\\", "/")).replace(/^\.\//, "");
const inside = (value: string) => value !== ".." && !value.startsWith("../") && !path.isAbsolute(value);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** Static source dependencies only. Never reads a filesystem or executes repository code. */
export function analyzeRepositoryImpact(snapshot: PullSnapshot): DependencyImpact {
  const warnings = new Set(snapshot.warnings);
  warnings.add("Static dependency analysis is not browser runtime coverage; framework routing, server behavior and external dependencies still require observed tests.");
  const changed = new Set(snapshot.files.flatMap((file) => [file.path, ...(file.previousPath ? [file.previousPath] : [])]).map(normalize));
  const reverse = new Map<string, Set<string>>();
  let edgeCount = 0;
  let consumed = 0;
  let sourceCount = 0;
  const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));

  for (const revision of ["base", "head"] as const) {
    const sources = new Map<string, string>();
    for (const source of snapshot.sources) {
      if (source.revision !== revision) continue;
      const name = normalize(source.path);
      if (!inside(name)) { warnings.add("Incomplete source snapshot: an invalid repository path was excluded."); continue; }
      if (++sourceCount > MAX_SOURCES || (consumed += source.content.length) > MAX_BYTES || source.content.length > 1_000_000) {
        warnings.add("Incomplete source snapshot: static analysis source/size bound reached; omitted sources may contain consumers.");
        continue;
      }
      sources.set(name, source.content);
    }
    for (const file of snapshot.files) {
      const name = normalize(revision === "base" ? file.previousPath ?? file.path : file.path);
      if ((revision === "base" && file.status === "added") || (revision === "head" && ["removed", "deleted"].includes(file.status))) continue;
      if (CODE.test(name) && !sources.has(name)) warnings.add(`Incomplete source snapshot: ${revision} source missing for changed file ${name}.`);
    }
    const resolveFile = (candidate: string): string | undefined => {
      const name = normalize(candidate);
      if (!inside(name)) return;
      if (sources.has(name)) return name;
      // NodeNext-style imports often spell the emitted .js extension in TypeScript source.
      const emittedExtension = path.extname(name).toLowerCase();
      const substitutions = emittedExtension === ".mjs" ? [".mts"] : emittedExtension === ".cjs" ? [".cts"] : [".ts", ".tsx"];
      if ([".js", ".jsx", ".mjs", ".cjs"].includes(emittedExtension)) {
        const stem = name.slice(0, -emittedExtension.length);
        for (const ext of substitutions) if (sources.has(stem + ext)) return stem + ext;
      }
      for (const ext of EXTENSIONS) if (sources.has(name + ext)) return name + ext;
      for (const ext of EXTENSIONS) if (sources.has(`${name}/index${ext}`)) return `${name}/index${ext}`;
    };
    const json = new Map<string, Record<string, unknown>>();
    for (const [name, content] of sources) {
      if (!/(?:^|\/)(?:tsconfig[^/]*|jsconfig[^/]*|package)\.json$/.test(name)) continue;
      const parsed = ts.parseConfigFileTextToJson(name, content);
      if (parsed.error || !object(parsed.config)) warnings.add(`Incomplete source snapshot: invalid configuration ${name} (${revision}).`);
      else json.set(name, parsed.config);
    }
    type Config = { base: string; hasBaseUrl: boolean; paths: Record<string, unknown>; pathsBase: string };
    const configs = new Map<string, Config>();
    const configFor = (name: string, visiting = new Set<string>()): Config => {
      const cached = configs.get(name);
      if (cached) return cached;
      if (visiting.has(name)) { warnings.add(`Incomplete source snapshot: circular configuration extends in ${name}.`); return { base: path.dirname(name), hasBaseUrl: false, paths: {}, pathsBase: path.dirname(name) }; }
      visiting.add(name);
      const value = json.get(name)!;
      let inherited: Config = { base: path.dirname(name), hasBaseUrl: false, paths: {}, pathsBase: path.dirname(name) };
      if (typeof value.extends === "string") {
        const target = resolveFile(path.join(path.dirname(name), value.extends));
        if (value.extends.startsWith(".") && target && !json.has(target)) {
          const parsed = ts.parseConfigFileTextToJson(target, sources.get(target)!);
          if (!parsed.error && object(parsed.config)) json.set(target, parsed.config);
        }
        if (value.extends.startsWith(".") && target && json.has(target)) inherited = configFor(target, visiting);
        else warnings.add(`Incomplete source snapshot: unresolved configuration extends ${value.extends} in ${name}.`);
      } else if (value.extends !== undefined) warnings.add(`Incomplete source snapshot: unsupported configuration extends in ${name}.`);
      const options = object(value.compilerOptions) ? value.compilerOptions : {};
      const base = typeof options.baseUrl === "string" ? normalize(path.join(path.dirname(name), options.baseUrl)) : inherited.base;
      const hasBaseUrl = typeof options.baseUrl === "string" || inherited.hasBaseUrl;
      const result: Config = {
        base, hasBaseUrl,
        paths: object(options.paths) ? options.paths : inherited.paths,
        pathsBase: hasBaseUrl ? base : object(options.paths) ? path.dirname(name) : inherited.pathsBase,
      };
      configs.set(name, result);
      visiting.delete(name);
      return result;
    };
    for (const name of json.keys()) if (/(?:^|\/)(?:tsconfig|jsconfig)\.json$/.test(name)) configFor(name);
    const configDirectories = new Map<string, Config>();
    for (const [name, config] of configs) {
      if (!/(?:^|\/)(?:tsconfig|jsconfig)\.json$/.test(name)) continue;
      const directory = path.dirname(name);
      if (!configDirectories.has(directory) || path.basename(name) === "tsconfig.json") configDirectories.set(directory, config);
    }
    const packages = new Map<string, { dir: string; value: Record<string, unknown> }>();
    const dependencies = new Set<string>();
    for (const [name, value] of json) {
      if (path.basename(name) !== "package.json") continue;
      if (typeof value.name === "string") packages.set(value.name, { dir: path.dirname(name), value });
      for (const key of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
        if (object(value[key])) for (const dependency of Object.keys(value[key])) dependencies.add(dependency);
      }
    }
    const exportTargets = (value: unknown): string[] => typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(exportTargets) : object(value) ? Object.values(value).flatMap(exportTargets) : [];
    const addEdge = (dependency: string, consumer: string) => {
      if (edgeCount >= MAX_EDGES) { warnings.add("Incomplete source snapshot: dependency edge bound reached."); return; }
      let consumers = reverse.get(dependency);
      if (!consumers) reverse.set(dependency, consumers = new Set());
      if (!consumers.has(consumer)) { consumers.add(consumer); edgeCount++; }
    };
    for (const [name, content] of sources) {
      if (!CODE.test(name)) {
        if (!name.endsWith(".json")) warnings.add(`Unsupported language: ${name}; behavior and dependencies are not parsed by the JS/TS graph.`);
        continue;
      }
      let config: Config | undefined;
      for (let directory = path.dirname(name); ; directory = path.dirname(directory)) {
        config = configDirectories.get(directory);
        if (config || directory === ".") break;
      }
      const resolveImport = (specifier: string) => {
        const targets = new Set<string>();
        let local = specifier.startsWith(".") || specifier.startsWith("/");
        if (local) {
          const target = resolveFile(specifier.startsWith("/") ? specifier.slice(1) : path.join(path.dirname(name), specifier));
          if (target) targets.add(target);
        } else {
          const mappings = Object.entries(config?.paths ?? {}).sort(([a], [b]) => b.replace("*", "").length - a.replace("*", "").length);
          for (const [alias, entries] of mappings) {
            const star = alias.indexOf("*");
            const match = star < 0 ? specifier === alias : specifier.startsWith(alias.slice(0, star)) && specifier.endsWith(alias.slice(star + 1)) && specifier.length >= alias.length - 1;
            if (!match) continue;
            local = true;
            const capture = star < 0 ? "" : specifier.slice(star, specifier.length - (alias.length - star - 1));
            if (Array.isArray(entries)) for (const entry of entries) if (typeof entry === "string") {
              const target = resolveFile(path.join(config!.pathsBase, entry.replace("*", capture)));
              if (target) targets.add(target);
            }
            break;
          }
          for (const [packageName, pkg] of packages) {
            if (specifier !== packageName && !specifier.startsWith(`${packageName}/`)) continue;
            local = true;
            const subpath = specifier.slice(packageName.length).replace(/^\//, "");
            const exports = pkg.value.exports;
            let entries: string[] = [];
            if (object(exports) && Object.keys(exports).some((key) => key.startsWith("."))) {
              const key = subpath ? `./${subpath}` : ".";
              entries = exportTargets(exports[key]);
              for (const [pattern, value] of Object.entries(exports)) {
                const star = pattern.indexOf("*");
                if (star >= 0 && key.startsWith(pattern.slice(0, star)) && key.endsWith(pattern.slice(star + 1))) {
                  const capture = key.slice(star, key.length - (pattern.length - star - 1));
                  entries.push(...exportTargets(value).map((entry) => entry.replace("*", capture)));
                }
              }
            } else if (!subpath) entries = exportTargets(exports);
            if (subpath) entries.push(subpath);
            else entries.push(...[pkg.value.source, pkg.value.module, pkg.value.main, "src/index", "index"].filter((entry): entry is string => typeof entry === "string"));
            for (const entry of entries) { const target = resolveFile(path.join(pkg.dir, entry)); if (target) targets.add(target); }
          }
          if (config?.hasBaseUrl) { const target = resolveFile(path.join(config.base, specifier)); if (target) targets.add(target); }
        }
        if (targets.size) for (const target of targets) addEdge(target, name);
        else {
          const packageName = specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0];
          if (local || /^[~@#]\//.test(specifier) || (!dependencies.has(packageName) && !builtins.has(specifier) && !specifier.startsWith("node:"))) {
            warnings.add(`Unresolved local import: ${name} -> ${specifier} (${revision}); source or alias configuration may be missing.`);
          }
        }
      };
      const source = ts.createSourceFile(name, content, ts.ScriptTarget.Latest, true);
      if ((source as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics?.length) warnings.add(`Incomplete source snapshot: syntax errors in ${name} (${revision}).`);
      const visit = (node: ts.Node) => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) resolveImport(node.moduleSpecifier.text);
        else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && node.moduleReference.expression && ts.isStringLiteralLike(node.moduleReference.expression)) resolveImport(node.moduleReference.expression.text);
        else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) resolveImport(node.argument.literal.text);
        else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
          const argument = node.arguments[0];
          if (argument && ts.isStringLiteralLike(argument)) resolveImport(argument.text);
          else warnings.add(`Computed import: ${name} (${revision}); runtime dependency targets cannot be determined statically.`);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
  }
  for (const name of changed) {
    if (!CODE.test(name) && !name.endsWith(".json")) warnings.add(`Unsupported language: ${name}; behavior and dependencies are not parsed by the JS/TS graph.`);
    if (/(?:^|\/)(?:package(?:-lock)?\.json|[^/]*lock[^/]*|tsconfig[^/]*\.json|jsconfig[^/]*\.json|[^/]*\.config\.[^/]+)$/.test(name)) warnings.add(`Broad change: ${name} may affect modules beyond static import edges.`);
  }
  const parents = new Map<string, string | undefined>();
  const depth = new Map<string, number>();
  const queue = [...changed].sort();
  for (const name of queue) { parents.set(name, undefined); depth.set(name, 0); }
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const dependency = queue[cursor];
    for (const consumer of reverse.get(dependency) ?? []) {
      if (parents.has(consumer)) continue;
      const nextDepth = depth.get(dependency)! + 1;
      if (nextDepth > 128) { warnings.add("Incomplete source snapshot: dependency traversal depth bound reached; deeper consumers may be omitted."); continue; }
      depth.set(consumer, nextDepth);
      parents.set(consumer, dependency);
      queue.push(consumer);
    }
  }
  const affectedFiles = queue.filter((name) => !changed.has(name)).sort().map((name) => {
    const via: string[] = [];
    for (let current: string | undefined = name; current !== undefined; current = parents.get(current)) via.push(current);
    return { path: name, via: via.reverse() };
  });
  return { changedFiles: [...changed].sort(), affectedFiles, warnings: [...warnings] };
}
