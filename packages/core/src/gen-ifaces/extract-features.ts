/**
 * PRFC-0027 build-time extraction of `features`, `byFeature`, and `deps` from
 * `PluginLibraryModule.features` and `PluginLibraryModule.deps` contribution slots
 * on the package's booted modules (matching `contributions.ts`'s reachability rule).
 */
import { LIBRARY_SLOTS } from "../plugin/contributions.js";
import {
  collectFeatureExprRefs,
  FeatureExprError,
  formatFeatureExpr,
  parseFeatureExpr,
} from "../plugin/feature-expr.js";
import {
  BUILTIN_PARTITION_VALIDATORS,
  isValidDepPackageName,
  isValidDepVersionConstraint,
  isValidFeatureIdent,
  type PluginTableDep,
  type PluginTableFeature,
} from "../plugin/table.js";
import type { GenState, ModuleClassEntry } from "./types.js";

export interface ExtractedFeatureTable {
  features?: Record<string, PluginTableFeature>;
  byFeature?: string[];
  deps?: PluginTableDep[];
}

function ownProp(obj: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function slotEntriesOf(
  meta: Record<string, unknown>,
  slot: string,
  loc: string,
  errors: string[],
): unknown[] {
  const contributes = ownProp(meta, "contributes");
  if (!contributes || typeof contributes !== "object" || Array.isArray(contributes)) return [];
  const raw = ownProp(contributes as Record<string, unknown>, slot);
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    errors.push(`${loc} must be an array`);
    return [];
  }
  return raw;
}

/**
 * Reaches only the modules listed by the package's default export (`modules` / `replaces`)
 * and their transitive `children`, matching `contributions.ts` (`bootedModules`).
 */
function bootedModuleRecords(state: GenState): ModuleClassEntry[] {
  if (!state.pluginDecl) return [];
  const byName = new Map<string, ModuleClassEntry>();
  for (const rec of state.moduleClasses.values()) {
    if (!byName.has(rec.className)) byName.set(rec.className, rec);
  }
  const visited = new Set<string>();
  const out: ModuleClassEntry[] = [];
  const visit = (name: string): void => {
    if (visited.has(name)) return;
    visited.add(name);
    const rec = byName.get(name);
    if (rec) out.push(rec);
    const manifest = Object.hasOwn(state.manifests, name) ? state.manifests[name] : undefined;
    if (!manifest) return;
    for (const child of manifest.children) {
      if (typeof child === "string") visit(child);
      else if (child && typeof child === "object" && Object.hasOwn(child, "keyed")) {
        const keyed = (child as { keyed?: unknown }).keyed;
        if (typeof keyed === "string") visit(keyed);
      }
    }
  };
  for (const name of [...state.pluginDecl.modules, ...state.pluginDecl.replaces]) {
    visit(name);
  }
  return out;
}

/**
 * Extracts and statically validates PRFC-0027 `features`, `byFeature`, and `deps`
 * from `contributes["PluginLibraryModule.features"]` and `contributes["PluginLibraryModule.deps"]`.
 */
export function extractFeatureTable(state: GenState): ExtractedFeatureTable {
  const { errors } = state;
  const reached = bootedModuleRecords(state);
  if (reached.length === 0) return {};

  const features = Object.create(null) as Record<string, PluginTableFeature>;
  const declaredFeatures = new Set<string>();
  const byFeatureSet = new Set<string>();
  const deps: PluginTableDep[] = [];

  // Pass 1: collect PluginLibraryModule.features contributions
  for (const { meta, file, className } of reached) {
    const slotLoc = `${file}: ${className}.contributes["${LIBRARY_SLOTS.features}"]`;
    const entries = slotEntriesOf(meta, LIBRARY_SLOTS.features, slotLoc, errors);
    for (const [idx, raw] of entries.entries()) {
      const loc = `${slotLoc}[${idx}]`;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        errors.push(`${loc} must be an object literal`);
        continue;
      }
      const spec = raw as Record<string, unknown>;
      const featName = ownProp(spec, "name");
      if (typeof featName !== "string" || !isValidFeatureIdent(featName)) {
        errors.push(`${loc}.name: invalid feature name`);
        continue;
      }
      if (Object.hasOwn(features, featName)) {
        errors.push(`${loc}: duplicate feature '${featName}'`);
        continue;
      }
      const kind = ownProp(spec, "kind");
      if (kind !== "additive" && kind !== "config") {
        errors.push(`${loc}.kind must be "additive" or "config"`);
        continue;
      }
      const rawDefault = ownProp(spec, "default");
      if (rawDefault !== undefined && typeof rawDefault !== "boolean") {
        errors.push(`${loc}.default must be a boolean`);
        continue;
      }
      const rawTitle = ownProp(spec, "title");
      if (rawTitle !== undefined && typeof rawTitle !== "string") {
        errors.push(`${loc}.title must be a string`);
        continue;
      }
      const rawTitleZh = ownProp(spec, "titleZh");
      if (rawTitleZh !== undefined && typeof rawTitleZh !== "string") {
        errors.push(`${loc}.titleZh must be a string`);
        continue;
      }
      const entry: {
        kind: "additive" | "config";
        default?: boolean;
        title?: string;
        titleZh?: string;
      } = { kind };
      if (rawDefault !== undefined) entry.default = rawDefault;
      if (rawTitle !== undefined) entry.title = rawTitle;
      if (rawTitleZh !== undefined) entry.titleZh = rawTitleZh;
      features[featName] = entry;
      declaredFeatures.add(featName);
    }
  }

  // Pass 2: collect PluginLibraryModule.deps contributions and validate FeatureExpr references
  for (const { meta, file, className } of reached) {
    const slotLoc = `${file}: ${className}.contributes["${LIBRARY_SLOTS.deps}"]`;
    const entries = slotEntriesOf(meta, LIBRARY_SLOTS.deps, slotLoc, errors);
    for (const [entryIdx, rawEntry] of entries.entries()) {
      const entryLoc = `${slotLoc}[${entryIdx}]`;
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
        errors.push(`${entryLoc} must be an object literal`);
        continue;
      }
      const block = rawEntry as Record<string, unknown>;
      const localNamespaces = new Set<string>();
      const rawByFeature = ownProp(block, "byFeature");
      if (rawByFeature !== undefined) {
        if (!Array.isArray(rawByFeature)) {
          errors.push(`${entryLoc}.byFeature must be a string[] of built-in partition namespaces`);
        } else {
          for (const item of rawByFeature) {
            if (typeof item !== "string" || !Object.hasOwn(BUILTIN_PARTITION_VALIDATORS, item)) {
              errors.push(
                `${entryLoc}.byFeature: '${String(item)}' is not a built-in PartitionFeature namespace`,
              );
              continue;
            }
            if (localNamespaces.has(item)) {
              errors.push(`${entryLoc}.byFeature: duplicate classifier namespace '${item}'`);
              continue;
            }
            localNamespaces.add(item);
            byFeatureSet.add(item);
          }
        }
      }

      const rawDeps = ownProp(block, "deps");
      if (!Array.isArray(rawDeps)) {
        errors.push(`${entryLoc}.deps is missing or not an array`);
        continue;
      }

      for (const [idx, rawDep] of rawDeps.entries()) {
        const depLoc = `${entryLoc}.deps[${idx}]`;
        if (!rawDep || typeof rawDep !== "object" || Array.isArray(rawDep)) {
          errors.push(`${depLoc} must be an object literal`);
          continue;
        }
        const d = rawDep as Record<string, unknown>;
        const depPkg = ownProp(d, "package");
        let depInvalid = false;
        if (typeof depPkg !== "string" || !isValidDepPackageName(depPkg)) {
          errors.push(
            `${depLoc}.package must be a valid npm package name (put the version constraint in 'version')`,
          );
          depInvalid = true;
        }
        const depVersion = ownProp(d, "version");
        if (typeof depVersion !== "string" || !isValidDepVersionConstraint(depVersion)) {
          errors.push(
            `${depLoc}.version is required and must be '=v', '>=v', or '>v' with an exact semver`,
          );
          depInvalid = true;
        }
        if (depInvalid) continue;

        let canonicalWhen: string | undefined;
        const rawWhen = ownProp(d, "when");
        if (rawWhen !== undefined) {
          const validInput =
            typeof rawWhen === "string" ||
            (Array.isArray(rawWhen) && rawWhen.every((x) => typeof x === "string"));
          if (!validInput) {
            errors.push(`${depLoc}.when must be a FeatureExpr string or string[]`);
            continue;
          }
          try {
            const ast = parseFeatureExpr(rawWhen as string | readonly string[]);
            const refs = collectFeatureExprRefs(ast);
            for (const feat of refs.additives) {
              if (!declaredFeatures.has(feat)) {
                errors.push(`${depLoc}.when references undeclared feature '${feat}'`);
              }
            }
            for (const { ns, value } of refs.partitions) {
              if (!localNamespaces.has(ns)) {
                errors.push(
                  `${depLoc}.when uses partition namespace '${ns}' not listed in byFeature`,
                );
                continue;
              }
              const checkVal = Object.hasOwn(BUILTIN_PARTITION_VALIDATORS, ns)
                ? BUILTIN_PARTITION_VALIDATORS[ns]
                : undefined;
              if (checkVal && !checkVal(value)) {
                errors.push(`${depLoc}.when has invalid value '${value}' for partition '${ns}'`);
              }
            }
            canonicalWhen = formatFeatureExpr(ast);
            // Guarantee canonical serialization round-trips through the parser.
            parseFeatureExpr(canonicalWhen);
          } catch (err) {
            const msg = err instanceof FeatureExprError ? err.message : String(err);
            errors.push(`${depLoc}.when: ${msg}`);
            continue;
          }
        }

        let depFeatures: string[] | undefined;
        const rawDepFeatures = ownProp(d, "features");
        if (rawDepFeatures !== undefined) {
          if (
            !Array.isArray(rawDepFeatures) ||
            !rawDepFeatures.every((x) => typeof x === "string" && isValidFeatureIdent(x))
          ) {
            errors.push(`${depLoc}.features must be a valid feature identifier string[]`);
            continue;
          }
          depFeatures = rawDepFeatures as string[];
        }

        deps.push({
          package: depPkg as string,
          version: depVersion as string,
          ...(canonicalWhen !== undefined ? { when: canonicalWhen } : {}),
          ...(depFeatures !== undefined ? { features: depFeatures } : {}),
        });
      }
    }
  }

  return {
    ...(Object.keys(features).length > 0 ? { features: { ...features } } : {}),
    ...(byFeatureSet.size > 0 ? { byFeature: [...byFeatureSet].sort() } : {}),
    ...(deps.length > 0 ? { deps } : {}),
  };
}
