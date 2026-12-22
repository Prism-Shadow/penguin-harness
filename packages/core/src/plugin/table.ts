/**
 * A plugin package's generated table, `ifaces.json` beside its `package.json`: what `gen-ifaces`
 * reads statically off the package's decorated classes — the manifest of every module (its
 * requires, provides, contributes and children) and the signature of every interface they name —
 * plus the `plugin` entry, the classes its default export lists. The host reads it without running
 * the package: the server's loader to boot a plugin's modules, the library to read what a plugin
 * carries for an Agent (./contributions.ts).
 *
 * What a package IS follows from its table (./kinds.ts), never from which directories it has.
 */
import fs from "node:fs";
import path from "node:path";
import { parse as parseSemver } from "semver";
import { parseManifest } from "../kernel/manifest.js";
import type { ManifestTable } from "../kernel/module.js";
import type { IfaceTable } from "../kernel/sig.js";
import {
  collectFeatureExprRefs,
  FeatureExprError,
  IDENT_PATTERN,
  NS_PATTERN,
  parseFeatureExpr,
  RESERVED_WORDS,
} from "./feature-expr.js";
import { isValidTargetValue } from "./features.js";
import { MAX_NPM_NAME_LENGTH, NPM_PACKAGE_NAME } from "./package-json.js";

/** Built-in Phase 1 PartitionFeature value validators shared by gen-ifaces and table readers. */
export const BUILTIN_PARTITION_VALIDATORS: Readonly<Record<string, (value: string) => boolean>> =
  Object.assign(Object.create(null) as Record<string, (value: string) => boolean>, {
    target: isValidTargetValue,
    os: (v: string) => v === "linux" || v === "darwin" || v === "win32" || v === "posix",
    arch: (v: string) => v === "x64" || v === "arm64",
    libc: (v: string) => v === "gnu" || v === "musl",
  });

function isExactSemver(version: string): boolean {
  const parsed = parseSemver(version);
  if (parsed === null) return false;
  const canonical =
    parsed.build.length > 0 ? `${parsed.version}+${parsed.build.join(".")}` : parsed.version;
  return canonical === version;
}

/** Whether `specifier` is a valid npm package name or `<npm-package-name>@<exact-semver>`. */
export function isValidDepPackageSpecifier(specifier: string): boolean {
  if (specifier.length === 0 || specifier !== specifier.trim()) return false;
  const at = specifier.startsWith("@")
    ? specifier.indexOf("@", specifier.indexOf("/") + 1)
    : specifier.indexOf("@");
  const name = at === -1 ? specifier : specifier.slice(0, at);
  if (!NPM_PACKAGE_NAME.test(name) || name.length > MAX_NPM_NAME_LENGTH) return false;
  if (at === -1) return true;
  const version = specifier.slice(at + 1);
  return isExactSemver(version);
}

/** Whether `name` is a valid PRFC-0027 additive/config feature identifier. */
export function isValidFeatureIdent(name: string): boolean {
  return IDENT_PATTERN.test(name) && !RESERVED_WORDS.has(name);
}

/** The generated table a plugin package ships beside its package.json. */
export const IFACES_FILE = "ifaces.json";

/** The `plugin` entry of a package's table: the names its default export lists, read statically by the generator. */
export interface PluginDeclaration {
  modules: readonly string[];
  replaces: readonly string[];
}

/** One static dependency entry projected into `ifaces.json#deps` (PRFC-0027). */
export interface PluginTableDep {
  package: string;
  when?: string;
  features?: readonly string[];
}

/** One static additive/config feature entry projected into `ifaces.json#features` (PRFC-0027). */
export interface PluginTableFeature {
  kind: "additive" | "config";
  default?: boolean;
  title?: string;
  titleZh?: string;
}

/** A package's table, read and checked. */
export interface PluginTable {
  /** The `ifaces.json` it was read from. */
  file: string;
  ifaces: IfaceTable;
  manifests: ManifestTable;
  /** What the default export names: the modules added and the nodes stood in for. */
  plugin: PluginDeclaration;
  /** Additive / config features declared by this package (PRFC-0027). */
  features?: Readonly<Record<string, PluginTableFeature>>;
  /** Built-in PartitionFeature namespaces used in `deps[*].when` (PRFC-0027). */
  byFeature?: readonly string[];
  /** Conditional or unconditional plugin dependencies projected from `Deps` (PRFC-0027). */
  deps?: readonly PluginTableDep[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parses a raw `ifaces.json` string and checks its structure (including optional PRFC-0027
 * `features`, `byFeature`, and `deps` fields). Throws naming `file` on any malformed table.
 */
export function parsePluginTable(text: string, file: string): PluginTable {
  let table: {
    ifaces?: unknown;
    types?: unknown;
    modules?: unknown;
    plugin?: unknown;
    features?: unknown;
    byFeature?: unknown;
    deps?: unknown;
  };
  try {
    table = JSON.parse(text) as typeof table;
  } catch {
    throw new Error(`${file}: not valid JSON`);
  }
  if (
    !isRecord(table) ||
    !isRecord(table.ifaces) ||
    !isRecord(table.types) ||
    !isRecord(table.modules)
  ) {
    throw new Error(`${file}: expected { ifaces, types, modules } (gen-ifaces output)`);
  }
  const names = (v: unknown): v is string[] =>
    Array.isArray(v) && v.every((n) => typeof n === "string");
  const plugin = (table.plugin ?? {}) as { modules?: unknown; replaces?: unknown };
  if (!isRecord(plugin) || !names(plugin.modules ?? []) || !names(plugin.replaces ?? [])) {
    throw new Error(`${file}#plugin: expected { modules: [<name>, …], replaces: [<name>, …] }`);
  }
  const manifests: Record<string, ManifestTable[string]> = {};
  for (const [name, doc] of Object.entries(table.modules)) {
    manifests[name] = parseManifest(doc, `${file}#modules.${name}`);
  }

  let features: Record<string, PluginTableFeature> | undefined;
  const declaredFeatures = new Set<string>();
  if (table.features !== undefined) {
    if (!isRecord(table.features)) {
      throw new Error(`${file}#features: expected an object`);
    }
    features = Object.create(null) as Record<string, PluginTableFeature>;
    for (const [featName, rawSpec] of Object.entries(table.features)) {
      if (!isValidFeatureIdent(featName)) {
        throw new Error(`${file}#features.${featName}: invalid feature identifier`);
      }
      if (!isRecord(rawSpec) || (rawSpec.kind !== "additive" && rawSpec.kind !== "config")) {
        throw new Error(`${file}#features.${featName}: expected { kind: "additive" | "config" }`);
      }
      if (rawSpec.default !== undefined && typeof rawSpec.default !== "boolean") {
        throw new Error(`${file}#features.${featName}.default: expected boolean`);
      }
      if (rawSpec.title !== undefined && typeof rawSpec.title !== "string") {
        throw new Error(`${file}#features.${featName}.title: expected string`);
      }
      if (rawSpec.titleZh !== undefined && typeof rawSpec.titleZh !== "string") {
        throw new Error(`${file}#features.${featName}.titleZh: expected string`);
      }
      declaredFeatures.add(featName);
      features[featName] = {
        kind: rawSpec.kind,
        ...(rawSpec.default !== undefined ? { default: rawSpec.default } : {}),
        ...(rawSpec.title !== undefined ? { title: rawSpec.title } : {}),
        ...(rawSpec.titleZh !== undefined ? { titleZh: rawSpec.titleZh } : {}),
      };
    }
  }

  let byFeature: string[] | undefined;
  const declaredNamespaces = new Set<string>();
  if (table.byFeature !== undefined) {
    if (!names(table.byFeature)) {
      throw new Error(`${file}#byFeature: expected string[]`);
    }
    for (const ns of table.byFeature) {
      if (!NS_PATTERN.test(ns) || RESERVED_WORDS.has(ns)) {
        throw new Error(`${file}#byFeature: invalid partition namespace '${ns}'`);
      }
      if (declaredNamespaces.has(ns)) {
        throw new Error(`${file}#byFeature: duplicate partition namespace '${ns}'`);
      }
      declaredNamespaces.add(ns);
    }
    byFeature = table.byFeature;
  }

  let deps: PluginTableDep[] | undefined;
  if (table.deps !== undefined) {
    if (!Array.isArray(table.deps)) {
      throw new Error(`${file}#deps: expected an array`);
    }
    deps = [];
    for (const [i, rawDep] of table.deps.entries()) {
      if (
        !isRecord(rawDep) ||
        typeof rawDep.package !== "string" ||
        !isValidDepPackageSpecifier(rawDep.package)
      ) {
        throw new Error(
          `${file}#deps[${i}].package: expected a valid npm package name or exact <name>@<semver>`,
        );
      }
      if (rawDep.when !== undefined) {
        if (typeof rawDep.when !== "string") {
          throw new Error(`${file}#deps[${i}].when: expected string`);
        }
        let ast;
        try {
          ast = parseFeatureExpr(rawDep.when);
        } catch (err) {
          const msg = err instanceof FeatureExprError ? err.message : String(err);
          throw new Error(`${file}#deps[${i}].when: ${msg}`);
        }
        const refs = collectFeatureExprRefs(ast);
        for (const add of refs.additives) {
          if (!declaredFeatures.has(add)) {
            throw new Error(`${file}#deps[${i}].when: references undeclared feature '${add}'`);
          }
        }
        for (const { ns, value } of refs.partitions) {
          if (!declaredNamespaces.has(ns)) {
            throw new Error(
              `${file}#deps[${i}].when: uses partition namespace '${ns}' not listed in byFeature`,
            );
          }
          if (Object.hasOwn(BUILTIN_PARTITION_VALIDATORS, ns)) {
            if (!BUILTIN_PARTITION_VALIDATORS[ns]!(value)) {
              throw new Error(
                `${file}#deps[${i}].when: invalid value '${value}' for partition '${ns}'`,
              );
            }
          }
        }
      }
      if (rawDep.features !== undefined) {
        if (!names(rawDep.features) || !rawDep.features.every((f) => isValidFeatureIdent(f))) {
          throw new Error(
            `${file}#deps[${i}].features: expected valid feature identifier string[]`,
          );
        }
      }
      deps.push({
        package: rawDep.package,
        ...(rawDep.when !== undefined ? { when: rawDep.when } : {}),
        ...(rawDep.features !== undefined ? { features: rawDep.features } : {}),
      });
    }
  }

  return {
    file,
    ifaces: { ifaces: table.ifaces, types: table.types } as IfaceTable,
    manifests,
    plugin: {
      modules: (plugin.modules ?? []) as string[],
      replaces: (plugin.replaces ?? []) as string[],
    },
    ...(features !== undefined ? { features } : {}),
    ...(byFeature !== undefined ? { byFeature } : {}),
    ...(deps !== undefined ? { deps } : {}),
  };
}

/**
 * Reads the table of the package at `dir`. Null when the package has no `ifaces.json` (it was
 * never built); throws, naming the file, when the table will not read — not JSON, not the
 * generator's shape, a module manifest the kernel refuses.
 */
export function readPluginTable(dir: string): PluginTable | null {
  const file = path.join(dir, IFACES_FILE);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  return parsePluginTable(text, file);
}

const PLUGIN_CODE_EXTS = new Set([".js", ".mjs", ".cjs"]);

function hasNestedPackageJson(startDir: string, stopDir: string): boolean {
  const stop = path.resolve(stopDir);
  let cursor = path.resolve(startDir);
  while (cursor !== stop) {
    if (fs.existsSync(path.join(cursor, "package.json"))) return true;
    const parent = path.dirname(cursor);
    if (parent === cursor) return true;
    cursor = parent;
  }
  return false;
}

function resolveDeclaredPluginEntry(dir: string, target: string): string | null {
  if (
    !target.startsWith("./") ||
    target.includes("\\") ||
    target.includes("\0") ||
    target.includes("*")
  ) {
    return null;
  }
  const segments = target.slice(2).split("/");
  const leaf = segments[segments.length - 1];
  if (
    leaf === undefined ||
    segments.some((s) => s === "" || s === "." || s === ".." || s === "node_modules")
  ) {
    return null;
  }
  if (!PLUGIN_CODE_EXTS.has(path.extname(leaf).toLowerCase())) {
    return null;
  }
  const candidate = path.resolve(dir, ...segments);
  let realRoot: string;
  let realEntry: string;
  try {
    realRoot = fs.realpathSync(dir);
    realEntry = fs.realpathSync(candidate);
  } catch {
    return null;
  }
  const relFromRoot = path.relative(realRoot, realEntry);
  if (
    relFromRoot === "" ||
    relFromRoot === ".." ||
    relFromRoot.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relFromRoot) ||
    relFromRoot.split(path.sep).includes("node_modules")
  ) {
    return null;
  }
  if (!PLUGIN_CODE_EXTS.has(path.extname(realEntry).toLowerCase())) {
    return null;
  }
  try {
    if (!fs.statSync(realEntry).isFile()) return null;
  } catch {
    return null;
  }
  if (
    hasNestedPackageJson(path.dirname(candidate), dir) ||
    hasNestedPackageJson(path.dirname(realEntry), realRoot)
  ) {
    return null;
  }
  return candidate;
}

/**
 * The file an `import "<name>"` of the package at `dir` would load: `exports["."]` — a string, or
 * its `import` / `node` / `default` condition — else `main` (with `.js` supplied when it is written
 * without one), else `index.js`. When `options.preferPluginExport` is true and `exports["./plugin"]`
 * is declared, resolves that target with the same condition selection, validating that it is a real
 * contained relative code file inside `dir` without falling back to the root entry if broken. Null
 * when the package.json will not read (or when an explicit `./plugin` declaration is invalid). The
 * default root file may not exist: a package that carries only content has no entry at all.
 */
export function packageEntry(
  dir: string,
  options?: { preferPluginExport?: boolean },
): string | null {
  let pkg: { exports?: unknown; main?: unknown };
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as unknown;
    if (!isRecord(raw)) return null;
    pkg = raw as typeof pkg;
  } catch {
    return null;
  }
  const condition = (value: unknown): string | null => {
    if (typeof value === "string") return value;
    if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
    const v = value as Record<string, unknown>;
    return condition(v.import) ?? condition(v.node) ?? condition(v.default) ?? null;
  };
  let rel: string | null = null;
  const exp = pkg.exports;
  if (options?.preferPluginExport === true && isRecord(exp) && Object.hasOwn(exp, "./plugin")) {
    const target = condition(exp["./plugin"]);
    return target === null ? null : resolveDeclaredPluginEntry(dir, target);
  }
  if (typeof exp === "string") rel = exp;
  else if (exp !== null && typeof exp === "object") {
    const table = exp as Record<string, unknown>;
    rel = condition("." in table ? table["."] : table);
  }
  rel ??= typeof pkg.main === "string" ? pkg.main : "./index.js";
  const file = path.resolve(dir, rel);
  if (!fs.existsSync(file) && path.extname(file) === "" && fs.existsSync(`${file}.js`)) {
    return `${file}.js`;
  }
  return file;
}
