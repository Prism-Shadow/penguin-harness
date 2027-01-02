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
import { noteUnread } from "./kept-read.js";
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

export type DepVersionOp = "=" | ">=" | ">";

export interface ParsedDepVersionConstraint {
  readonly op: DepVersionOp;
  readonly version: string;
}

/** Whether `name` is a pure valid npm package name (no `@version` suffix). */
export function isValidDepPackageName(name: string): boolean {
  return (
    name.length > 0 &&
    name === name.trim() &&
    name.length <= MAX_NPM_NAME_LENGTH &&
    NPM_PACKAGE_NAME.test(name)
  );
}

/**
 * Parses a required PRFC-0027 dependency version constraint: strictly `=v`, `>=v`, or `>v`
 * where `v` is an exact canonical SemVer (`major.minor.patch[-pre][+build]`).
 * Returns `null` for bare versions, `^`, `~`, `*`, whitespace, or invalid SemVer.
 */
export function parseDepVersionConstraint(constraint: string): ParsedDepVersionConstraint | null {
  if (constraint.length === 0 || constraint !== constraint.trim()) return null;
  let op: DepVersionOp;
  let version: string;
  if (constraint.startsWith(">=")) {
    op = ">=";
    version = constraint.slice(2);
  } else if (constraint.startsWith(">")) {
    op = ">";
    version = constraint.slice(1);
  } else if (constraint.startsWith("=")) {
    op = "=";
    version = constraint.slice(1);
  } else {
    return null;
  }
  if (!isExactSemver(version)) return null;
  return { op, version };
}

/** Whether `constraint` is a valid PRFC-0027 dependency version constraint (`=v`, `>=v`, or `>v`). */
export function isValidDepVersionConstraint(constraint: string): boolean {
  return parseDepVersionConstraint(constraint) !== null;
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
  version: string;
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
        !isValidDepPackageName(rawDep.package)
      ) {
        throw new Error(
          `${file}#deps[${i}].package: expected a valid npm package name (put the version constraint in 'version')`,
        );
      }
      if (typeof rawDep.version !== "string" || !isValidDepVersionConstraint(rawDep.version)) {
        throw new Error(
          `${file}#deps[${i}].version: required and must be '=v', '>=v', or '>v' with an exact semver`,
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
        version: rawDep.version,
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

const MAX_PLUGIN_TABLE_CACHE = 128;
const pluginTableCache = new Map<string, PluginTable>();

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
  const cached = pluginTableCache.get(text);
  if (cached !== undefined) {
    return cached.file === file ? cached : { ...cached, file };
  }
  const parsed = parsePluginTable(text, file);
  if (pluginTableCache.size >= MAX_PLUGIN_TABLE_CACHE) {
    const oldest = pluginTableCache.keys().next().value;
    if (oldest !== undefined) pluginTableCache.delete(oldest);
  }
  pluginTableCache.set(text, parsed);
  return parsed;
}

const ROOT_EXPORT_CONDITIONS = new Set(["node", "node-addons", "import", "module-sync", "default"]);

// Matches Node ESM PACKAGE_TARGET_RESOLVE for root imports:
// - unmatched condition branches return undefined and fall through;
// - null or invalid targets return null and block subsequent condition keys;
// - arrays try elements in order (skipping unmatched and null/invalid fallbacks, empty -> null).
function selectRootCondition(value: unknown): string | null | undefined {
  if (typeof value === "string") {
    if (!value.startsWith("./")) return null;
    const segments = value.slice(2).split("/");
    return segments.some((s) => s === "." || s === ".." || s === "node_modules") ? null : value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    let sawNull = false;
    for (const item of value) {
      const hit = selectRootCondition(item);
      if (typeof hit === "string") return hit;
      if (hit === null) sawNull = true;
    }
    return sawNull ? null : undefined;
  }
  if (!isRecord(value)) return null;
  for (const [key, nested] of Object.entries(value)) {
    if (!ROOT_EXPORT_CONDITIONS.has(key)) continue;
    const hit = selectRootCondition(nested);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/**
 * The file an `import "<name>"` of the package at `dir` would load: `exports` root target
 * (`"."`, string, array fallback, or conditional object matching Node ESM default conditions;
 * `null` when `exports` omits `"."` or blocks the root) — else `main` (with `.js` supplied when
 * written without one), else `index.js`. Null when the package.json will not read. The file may
 * not exist: a package that carries only content has no entry at all.
 */
export function packageEntry(dir: string): string | null {
  let pkg: { exports?: unknown; main?: unknown };
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as unknown;
    if (!isRecord(raw)) return null;
    pkg = raw as typeof pkg;
  } catch (err) {
    noteUnread(err);
    return null;
  }
  const exp = pkg.exports;
  if (exp !== undefined && exp !== null) {
    let rel: string | null | undefined;
    if (typeof exp === "string" || Array.isArray(exp)) {
      rel = selectRootCondition(exp);
    } else if (isRecord(exp)) {
      const keys = Object.keys(exp);
      if (keys.length > 0 && keys.every((k) => k.startsWith("."))) {
        rel = Object.hasOwn(exp, ".") ? selectRootCondition(exp["."]) : null;
      } else if (keys.length > 0 && keys.every((k) => !k.startsWith("."))) {
        rel = selectRootCondition(exp);
      } else {
        rel = null;
      }
    }
    if (typeof rel !== "string") return null;
    return path.resolve(dir, rel);
  }
  const rel = typeof pkg.main === "string" ? pkg.main : "./index.js";
  const file = path.resolve(dir, rel);
  if (!fs.existsSync(file) && path.extname(file) === "" && fs.existsSync(`${file}.js`)) {
    return `${file}.js`;
  }
  return file;
}
