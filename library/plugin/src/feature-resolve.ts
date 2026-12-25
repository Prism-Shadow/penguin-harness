/**
 * PRFC-0027 static pre-install feature resolution and market catalog filtering.
 *
 * Guarantees:
 * - **Zero `.tgz` downloads before consent**: `resolvePluginInstallPlan` only fetches
 *   integrity-pinned `ifaces.json` files from authorized index/mirror origins and evaluates
 *   `when` expressions statically using built-in host partitions (`target`, `os`, `arch`, `libc`).
 * - **Monotone additive feature union**: additive features cannot be negated in `when` guards
 *   (negative platform predicates like `!os:win32` remain allowed). Exact `=v` pins are for
 *   single-owner backing packages, while shared dependencies use lower bounds (`>=v`, `>v`) that
 *   resolve to the highest compatible release; any version conflict or cycle fails immediately.
 * - **Keywords are display-only**: `filterMarketEntries` hides `internal` and non-host `target:*`
 *   entries from catalog browsing by default without restricting installation or direct lookup.
 */
import {
  createBuiltinPartitionEvaluator,
  currentHostTargetTriple,
  evaluateFeatureExpr,
  isValidDepPackageName,
  isValidDepPackageSpecifier,
  isValidFeatureIdent,
  normalizeTargetValue,
  parseDepVersionConstraint,
  parseFeatureExpr,
  parsePluginIfaceTable,
  type FeatureExpr,
  type HostEnvironment,
  type ParsedDepVersionConstraint,
  type PluginTable,
} from "@prismshadow/penguin-core";
import {
  compareSemver,
  indexChannelOf,
  isCompatibleWithPenguin,
  type IndexChannel,
  type IndexDocumentEntry,
} from "@prismshadow/penguin-core/plugin-index";
import {
  allowedOriginsOf,
  AssetIntegrityError,
  canonicalSha512Digest,
  fetchVerifiedAsset,
  resolveAssetAddresses,
} from "./asset-verify.js";
import { pluginProxyMirrors, type PluginProxyRule } from "./registry.js";

export const DEFAULT_PLAN_TIMEOUT_MS = 60_000;

/** Options for {@link filterMarketEntries}. */
export interface FilterMarketEntriesOptions {
  /** Include entries carrying the `"internal"` keyword (default: false). */
  showInternal?: boolean;
  /** Include entries whose `target:*` keywords do not match this host (default: false). */
  showAllTargets?: boolean;
  /** Include entries whose `compatible.penguin` ranges do not match `penguinVersion` (default: false). */
  showIncompatible?: boolean;
  /** Host Penguin version to check against `compatible.penguin`; omitted skips compatibility filtering. */
  penguinVersion?: string;
  /** Override host platform detection (for testing / cross-platform planning). */
  hostEnv?: HostEnvironment;
}

/**
 * Filters index entries for market catalog display according to flat atomic `keywords`
 * (`"internal"` and `"target:<triple-or-alias>"`) and `compatible.penguin` host version ranges.
 * Display-only: never blocks installation.
 */
export function filterMarketEntries(
  entries: readonly IndexDocumentEntry[],
  options: FilterMarketEntriesOptions = {},
): IndexDocumentEntry[] {
  const showInternal = options.showInternal === true;
  const showAllTargets = options.showAllTargets === true;
  const showIncompatible = options.showIncompatible === true;
  const penguinVersion = options.penguinVersion;
  const hostTriple = currentHostTargetTriple(options.hostEnv);

  return entries.filter((entry) => {
    if (
      !showIncompatible &&
      penguinVersion !== undefined &&
      !isCompatibleWithPenguin(entry.compatible, penguinVersion)
    ) {
      return false;
    }
    const keywords = entry.keywords;
    if (keywords === undefined || keywords.length === 0) return true;
    if (!showInternal && keywords.includes("internal")) return false;
    if (!showAllTargets) {
      const targetKeywords = keywords
        .filter((kw) => kw.startsWith("target:"))
        .map((kw) => normalizeTargetValue(kw.slice("target:".length)));
      if (
        targetKeywords.length > 0 &&
        (hostTriple === null || !targetKeywords.includes(hostTriple))
      ) {
        return false;
      }
    }
    return true;
  });
}

/** One resolved package in an {@link InstallPlan}, ordered dependencies-first. */
export interface InstallPlanItem {
  name: string;
  version: string;
  entry: IndexDocumentEntry;
  channel: IndexChannel;
  /** Integrity digest of `ifaces.json` when the package declares one in the index. */
  ifacesIntegrity?: string;
  /** Parsed `ifaces.json` when the package declares one in the index; `null` for pure backing packages. */
  table: PluginTable | null;
  /** Active additive features on this package after multi-path union. */
  activeFeatures: string[];
  /** Whether this package is the user-requested root package. */
  isRoot: boolean;
  /** Package names within the plan that depend on this package. */
  requiredBy: string[];
  /** Package names this package depends on after feature evaluation. */
  dependencies: string[];
  /** Whether this package declares runtime modules in its `ifaces.json`. */
  declaresModules: boolean;
}

/** Pure static install plan computed before downloading any `.tgz` archive. */
export interface InstallPlan {
  root: {
    name: string;
    version: string;
    requestedFeatures: string[];
  };
  hostTargetTriple: string | null;
  /** Packages in topological order (dependencies first, root last). */
  items: InstallPlanItem[];
}

/** Options for {@link resolvePluginInstallPlan}. */
export interface ResolveInstallPlanOptions {
  /** Root plugin specifier (`name` or `name@version`). */
  specifier: string;
  /** Optional additive features explicitly requested on the root plugin. */
  requestedFeatures?: readonly string[];
  /** Full index entries (including `internal` backing packages). */
  entries: readonly IndexDocumentEntry[];
  /** Base URLs of the index document(s), used to resolve relative `ifaces` URLs and enforce origin policy. */
  indexBaseUrls?: readonly string[];
  /** Optional CDN mirror rules applied to `ifaces` and release channel URLs. */
  mirrors?: readonly PluginProxyRule[];
  /** Override host environment for deterministic cross-platform testing. */
  hostEnv?: HostEnvironment;
  fetchImpl?: typeof fetch;
  /** Per-asset fetch timeout (ms). */
  timeoutMs?: number;
  /** Aggregate deadline across the entire plan resolution (ms). */
  planTimeoutMs?: number;
  maxIfacesBytes?: number;
}

/** Error raised when static pre-install feature resolution cannot produce a valid plan. */
export class FeatureResolveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeatureResolveError";
  }
}

/** Parses and strictly validates `@scope/name`, `name`, or `<name>@<exact-semver>`. */
function splitSpecifier(specifier: string): { name: string; version: string | undefined } {
  const trimmed = specifier.trim();
  if (!isValidDepPackageSpecifier(trimmed)) {
    throw new FeatureResolveError(
      `invalid plugin specifier ${JSON.stringify(specifier)}: expected a valid npm package name or exact <name>@<semver>`,
    );
  }
  const at = trimmed.startsWith("@")
    ? trimmed.indexOf("@", trimmed.indexOf("/") + 1)
    : trimmed.indexOf("@");
  if (at === -1) return { name: trimmed, version: undefined };
  return { name: trimmed.slice(0, at), version: trimmed.slice(at + 1) };
}

/** Rejects negated additive feature guards (monotone additive features) while allowing negated partitions and config flags. */
function assertNoNegatedAdditive(
  expr: FeatureExpr,
  contextLabel: string,
  declaredConfig: ReadonlySet<string> = new Set(),
): void {
  const walk = (node: FeatureExpr, underNot: boolean): void => {
    switch (node.op) {
      case "additive":
        if (underNot && !declaredConfig.has(node.name)) {
          throw new FeatureResolveError(
            `${contextLabel}: negated additive feature '!${node.name}' is forbidden (additive features are monotone)`,
          );
        }
        return;
      case "partition":
        return;
      case "not":
        walk(node.arg, !underNot);
        return;
      case "and":
      case "or":
        for (const arg of node.args) walk(arg, underNot);
        return;
    }
  };
  walk(expr, false);
}

function formatDepConstraint(constraint: ParsedDepVersionConstraint): string {
  return `${constraint.op}${constraint.version}`;
}

function satisfiesDepConstraint(
  candidateVersion: string,
  constraint: ParsedDepVersionConstraint,
): boolean {
  if (constraint.op === "=") return candidateVersion === constraint.version;
  const cmp = compareSemver(candidateVersion, constraint.version);
  return constraint.op === ">=" ? cmp >= 0 : cmp > 0;
}

/**
 * Checks whether a set of `=v` / `>=v` / `>v` constraints has a non-empty intersection:
 * - Multiple distinct `=v` pins conflict.
 * - An exact `=v` pin that fails any `>=w` or `>w` lower bound conflicts.
 * - Pure `>=` / `>` lower bounds are always mutually compatible.
 */
function areConstraintsCompatible(constraints: readonly ParsedDepVersionConstraint[]): boolean {
  let exact: string | null = null;
  for (const c of constraints) {
    if (c.op === "=") {
      if (exact !== null && exact !== c.version) return false;
      exact = c.version;
    }
  }
  if (exact !== null) {
    for (const c of constraints) {
      if (!satisfiesDepConstraint(exact, c)) return false;
    }
  }
  return true;
}

function normalizeConstraints(
  constraints: readonly ParsedDepVersionConstraint[],
): ParsedDepVersionConstraint[] {
  const byKey = new Map<string, ParsedDepVersionConstraint>();
  for (const c of constraints) byKey.set(formatDepConstraint(c), c);
  return [...byKey.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, c]) => c);
}

/** Picks the highest-SemVer installable `(entry, channel)` matching `constraints`. */
function pickEntryAndChannel(
  entries: readonly IndexDocumentEntry[],
  name: string,
  constraints: readonly ParsedDepVersionConstraint[],
  mirrors: readonly PluginProxyRule[] | undefined,
): { entry: IndexDocumentEntry; channel: IndexChannel } {
  const pool = entries
    .filter(
      (e) =>
        e.name === name &&
        isValidDepPackageSpecifier(`${e.name}@${e.version}`) &&
        constraints.every((c) => satisfiesDepConstraint(e.version, c)),
    )
    .sort((a, b) => compareSemver(b.version, a.version));
  const label =
    constraints.length > 0
      ? `${name} (${normalizeConstraints(constraints).map(formatDepConstraint).join(", ")})`
      : name;
  if (pool.length === 0) {
    throw new FeatureResolveError(`plugin ${label} was not found in the plugin index`);
  }
  const rewrite =
    mirrors !== undefined && mirrors.length > 0
      ? (u: string) => pluginProxyMirrors(u, mirrors)
      : undefined;
  let lastFault: string | null = null;
  for (const entry of pool) {
    const picked = indexChannelOf(entry);
    if (picked.channel === null) {
      lastFault = picked.fault;
      continue;
    }
    if (canonicalSha512Digest(picked.channel.integrity) === null) {
      lastFault = `${entry.name}@${entry.version}'s release channel does not pin a canonical 64-byte sha512 digest`;
      continue;
    }
    let channel = picked.channel;
    if (rewrite !== undefined) {
      const extra = rewrite(channel.url).filter((u) => u !== channel.url);
      if (extra.length > 0) {
        channel = { ...channel, mirrors: [...(channel.mirrors ?? []), ...extra] };
      }
    }
    return { entry, channel };
  }
  throw new FeatureResolveError(
    lastFault ?? `plugin ${label} has no installable release channel in the plugin index`,
  );
}

/**
 * Statically resolves a plugin and its conditional feature dependencies using ONLY the index
 * document and integrity-pinned `ifaces.json` assets. Zero `.tgz` tarballs are downloaded.
 */
export async function resolvePluginInstallPlan(
  options: ResolveInstallPlanOptions,
): Promise<InstallPlan> {
  const { name: rootName, version: rootVersion } = splitSpecifier(options.specifier);
  const hostTargetTriple = currentHostTargetTriple(options.hostEnv);
  const partitionEvaluator = createBuiltinPartitionEvaluator(options.hostEnv);
  const baseUrls = options.indexBaseUrls ?? [];
  const rewrite =
    options.mirrors !== undefined && options.mirrors.length > 0
      ? (u: string) => pluginProxyMirrors(u, options.mirrors!)
      : undefined;
  const allowedOrigins = allowedOriginsOf([
    ...baseUrls,
    ...(rewrite ? baseUrls.flatMap((u) => rewrite(u)) : []),
  ]);
  const deadline = Date.now() + (options.planTimeoutMs ?? DEFAULT_PLAN_TIMEOUT_MS);

  const requestedRootFeatures = [...new Set(options.requestedFeatures ?? [])].sort();
  for (const feat of requestedRootFeatures) {
    if (!isValidFeatureIdent(feat)) {
      throw new FeatureResolveError(`invalid requested feature identifier '${feat}'`);
    }
  }

  interface ResolvedNode {
    name: string;
    version: string;
    entry: IndexDocumentEntry;
    channel: IndexChannel;
    table: PluginTable | null;
    activeFeatures: Set<string>;
    requiredBy: Set<string>;
    dependencies: Set<string>;
  }

  const loadTable = async (entry: IndexDocumentEntry): Promise<PluginTable | null> => {
    const cacheKey = `${entry.name}@${entry.version}`;
    if (entry.ifaces === undefined && entry.ifacesIntegrity === undefined) {
      return null;
    }
    if (entry.ifaces === undefined || entry.ifacesIntegrity === undefined) {
      throw new AssetIntegrityError(
        `${cacheKey}: index entry must provide both ifaces and ifacesIntegrity together`,
      );
    }
    if (allowedOrigins.size === 0) {
      throw new AssetIntegrityError(
        `${cacheKey}: remote ifaces fetch requires explicit indexBaseUrls origin provenance`,
      );
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new FeatureResolveError("plugin install plan resolution exceeded its time budget");
    }
    const addresses = resolveAssetAddresses(entry.ifaces, baseUrls, rewrite, allowedOrigins);
    const effectiveOrigins = new Set([...allowedOrigins, ...allowedOriginsOf(addresses)]);
    const bytes = await fetchVerifiedAsset(addresses, entry.ifacesIntegrity, {
      label: `${cacheKey} ifaces.json`,
      fetchImpl: options.fetchImpl,
      allowedOrigins: effectiveOrigins,
      timeoutMs: Math.min(options.timeoutMs ?? remainingMs, remainingMs),
      deadlineMs: deadline,
      ...(options.maxIfacesBytes !== undefined ? { maxBytes: options.maxIfacesBytes } : {}),
    });
    const text = Buffer.from(bytes).toString("utf8");
    try {
      return parsePluginIfaceTable(text, `${cacheKey} ifaces.json`);
    } catch (err) {
      throw new FeatureResolveError(
        `${cacheKey}: invalid ifaces.json: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const nodes = new Map<string, ResolvedNode>();
  const constraints = new Map<string, Map<string, Set<string>>>();
  const worklist: string[] = [];
  const queued = new Set<string>();
  const enqueue = (name: string) => {
    if (!queued.has(name)) {
      queued.add(name);
      worklist.push(name);
    }
  };

  const recordConstraint = (
    pkg: string,
    constraint: ParsedDepVersionConstraint,
    requester: string,
  ) => {
    const raw = formatDepConstraint(constraint);
    let byConstraint = constraints.get(pkg);
    if (byConstraint === undefined) {
      byConstraint = new Map();
      constraints.set(pkg, byConstraint);
    }
    let reqs = byConstraint.get(raw);
    if (reqs === undefined) {
      reqs = new Set();
      byConstraint.set(raw, reqs);
    }
    reqs.add(requester);
  };

  const formatConflict = (pkg: string, selectedVersion?: string): string => {
    const byConstraint = constraints.get(pkg);
    const parts = byConstraint
      ? [...byConstraint.entries()].map(
          ([v, reqs]) => `${v} (required by ${[...reqs].sort().join(", ")})`,
        )
      : [];
    const detail =
      selectedVersion !== undefined
        ? `=${selectedVersion} (selected) vs ${parts.join(" vs ")}`
        : parts.join(" vs ");
    return `conflicting versions for ${pkg}: ${detail}`;
  };

  const createNode = async (
    name: string,
    effectiveConstraints: readonly ParsedDepVersionConstraint[],
    requestedFeatures: readonly string[],
  ): Promise<ResolvedNode> => {
    const { entry, channel } = pickEntryAndChannel(
      options.entries,
      name,
      effectiveConstraints,
      options.mirrors,
    );
    const table = await loadTable(entry);
    const declaredAdditive = new Set(
      Object.entries(table?.features ?? {})
        .filter(([, meta]) => meta.kind === "additive")
        .map(([feat]) => feat),
    );
    const activeFeatures = new Set<string>();
    for (const feat of requestedFeatures) {
      if (!declaredAdditive.has(feat)) {
        throw new FeatureResolveError(
          `${entry.name}@${entry.version} does not declare additive feature '${feat}'`,
        );
      }
      activeFeatures.add(feat);
    }
    for (const [feat, meta] of Object.entries(table?.features ?? {})) {
      if (meta.kind === "additive" && meta.default === true) activeFeatures.add(feat);
    }
    const node: ResolvedNode = {
      name: entry.name,
      version: entry.version,
      entry,
      channel,
      table,
      activeFeatures,
      requiredBy: new Set(),
      dependencies: new Set(),
    };
    nodes.set(name, node);
    enqueue(name);
    return node;
  };

  const rootConstraints: ParsedDepVersionConstraint[] =
    rootVersion !== undefined ? [{ op: "=", version: rootVersion }] : [];
  const rootNode = await createNode(rootName, rootConstraints, requestedRootFeatures);

  const topoSortOrThrowCycle = (): string[] => {
    const order: string[] = [];
    const state = new Map<string, "visiting" | "done">();
    const depsOf = (name: string): string[] =>
      [...(nodes.get(name)?.dependencies ?? [])].filter((d) => nodes.has(d)).sort();
    const frames: Array<{ name: string; deps: string[]; index: number }> = [
      { name: rootNode.name, deps: depsOf(rootNode.name), index: 0 },
    ];
    state.set(rootNode.name, "visiting");
    while (frames.length > 0) {
      const top = frames[frames.length - 1]!;
      if (top.index < top.deps.length) {
        const next = top.deps[top.index++]!;
        const st = state.get(next);
        if (st === "done") continue;
        if (st === "visiting") {
          const start = frames.findIndex((f) => f.name === next);
          const chain = [...frames.slice(start).map((f) => f.name), next].join(" -> ");
          throw new FeatureResolveError(`cyclic plugin dependency detected: ${chain}`);
        }
        state.set(next, "visiting");
        frames.push({ name: next, deps: depsOf(next), index: 0 });
      } else {
        frames.pop();
        state.set(top.name, "done");
        order.push(top.name);
      }
    }
    return order;
  };

  while (worklist.length > 0) {
    if (Date.now() > deadline) {
      throw new FeatureResolveError("plugin install plan resolution exceeded its time budget");
    }
    const currentName = worklist.shift()!;
    queued.delete(currentName);
    const node = nodes.get(currentName)!;

    const declaredConfig = new Set<string>();
    const guardEnabled = new Set<string>(node.activeFeatures);
    for (const [feat, meta] of Object.entries(node.table?.features ?? {})) {
      if (meta.kind === "config") {
        declaredConfig.add(feat);
        if (meta.default === true) guardEnabled.add(feat);
      }
    }

    // Evaluate active deps and group by target package so multiple edges from the same package
    // are checked together before selecting the target version.
    const grouped = new Map<
      string,
      { constraints: ParsedDepVersionConstraint[]; features: Set<string> }
    >();
    for (const dep of node.table?.deps ?? []) {
      let matched = true;
      if (dep.when !== undefined) {
        const ast = parseFeatureExpr(dep.when);
        assertNoNegatedAdditive(
          ast,
          `${node.name}@${node.version} dep ${dep.package}`,
          declaredConfig,
        );
        matched = await evaluateFeatureExpr(ast, {
          enabledFeatures: guardEnabled,
          checkPartition: (ns, value) => partitionEvaluator.checkPartition(ns, value),
        });
      }
      if (!matched) continue;
      if (!isValidDepPackageName(dep.package)) {
        throw new FeatureResolveError(
          `${node.name}@${node.version}: invalid dep package name ${JSON.stringify(dep.package)}`,
        );
      }
      const parsedConstraint = parseDepVersionConstraint(dep.version);
      if (parsedConstraint === null) {
        throw new FeatureResolveError(
          `${node.name}@${node.version}: dep ${dep.package} has invalid version constraint ${JSON.stringify(dep.version)}`,
        );
      }
      let entry = grouped.get(dep.package);
      if (entry === undefined) {
        entry = { constraints: [], features: new Set() };
        grouped.set(dep.package, entry);
      }
      entry.constraints.push(parsedConstraint);
      for (const feat of dep.features ?? []) entry.features.add(feat);
    }

    // Visit exact `=v` pins before lower-bound deps, alphabetically within each group.
    const orderedTargets = [...grouped.entries()].sort(([aName, a], [bName, b]) => {
      const aExact = a.constraints.some((c) => c.op === "=") ? 0 : 1;
      const bExact = b.constraints.some((c) => c.op === "=") ? 0 : 1;
      return aExact !== bExact ? aExact - bExact : aName.localeCompare(bName);
    });

    // Validate cycles, all version constraints, and index availability synchronously before any
    // remote `ifaces.json` fetch so known cycles or conflicts fail immediately without extra I/O.
    let touchedExisting = false;
    for (const [depPkg] of orderedTargets) {
      node.dependencies.add(depPkg);
      if (nodes.has(depPkg)) touchedExisting = true;
    }
    if (touchedExisting) topoSortOrThrowCycle();

    const toCreate: Array<{
      depPkg: string;
      allConstraints: ParsedDepVersionConstraint[];
      features: string[];
    }> = [];
    for (const [depPkg, spec] of orderedTargets) {
      for (const c of spec.constraints) recordConstraint(depPkg, c, currentName);
      const allConstraints = normalizeConstraints(
        [...constraints.get(depPkg)!.keys()].map((raw) => parseDepVersionConstraint(raw)!),
      );
      if (!areConstraintsCompatible(allConstraints)) {
        throw new FeatureResolveError(formatConflict(depPkg));
      }

      const existing = nodes.get(depPkg);
      if (existing === undefined) {
        pickEntryAndChannel(options.entries, depPkg, allConstraints, options.mirrors);
        toCreate.push({ depPkg, allConstraints, features: [...spec.features] });
      } else {
        existing.requiredBy.add(currentName);
        if (!allConstraints.every((c) => satisfiesDepConstraint(existing.version, c))) {
          if (allConstraints.some((c) => c.op === "=")) {
            throw new FeatureResolveError(formatConflict(depPkg, existing.version));
          }
          // All constraints are lower bounds (`>=v`/`>v`) and the already-selected highest version
          // does not satisfy the new bound — delegate to pickEntryAndChannel for the exact error.
          pickEntryAndChannel(options.entries, depPkg, allConstraints, options.mirrors);
          throw new FeatureResolveError(formatConflict(depPkg, existing.version));
        }
        const declaredAdditive = new Set(
          Object.entries(existing.table?.features ?? {})
            .filter(([, meta]) => meta.kind === "additive")
            .map(([feat]) => feat),
        );
        for (const feat of spec.features) {
          if (!declaredAdditive.has(feat)) {
            throw new FeatureResolveError(
              `${existing.name}@${existing.version} does not declare additive feature '${feat}'`,
            );
          }
          if (!existing.activeFeatures.has(feat)) {
            existing.activeFeatures.add(feat);
            enqueue(depPkg);
          }
        }
      }
    }

    for (const { depPkg, allConstraints, features } of toCreate) {
      const child = await createNode(depPkg, allConstraints, features);
      child.requiredBy.add(currentName);
    }
  }

  const order = topoSortOrThrowCycle();

  const items: InstallPlanItem[] = order.map((name) => {
    const node = nodes.get(name)!;
    const declaresModules =
      node.table !== null &&
      node.table.plugin.modules.length + node.table.plugin.replaces.length > 0;
    return {
      name: node.name,
      version: node.version,
      entry: node.entry,
      channel: node.channel,
      ...(node.entry.ifacesIntegrity !== undefined
        ? { ifacesIntegrity: node.entry.ifacesIntegrity }
        : {}),
      table: node.table,
      activeFeatures: [...node.activeFeatures].sort(),
      isRoot: node.name === rootNode.name,
      requiredBy: [...node.requiredBy].sort(),
      dependencies: [...node.dependencies].sort(),
      declaresModules,
    };
  });

  if (Date.now() > deadline) {
    throw new FeatureResolveError("plugin install plan resolution exceeded its time budget");
  }

  return {
    root: {
      name: rootNode.name,
      version: rootNode.version,
      requestedFeatures: requestedRootFeatures,
    },
    hostTargetTriple,
    items,
  };
}
