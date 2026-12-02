/**
 * PRFC-0027 static pre-install feature resolution and market catalog filtering.
 *
 * Guarantees:
 * - **Zero `.tgz` downloads before consent**: `resolvePluginInstallPlan` only fetches
 *   integrity-pinned `ifaces.json` files from authorized index/mirror origins and evaluates
 *   `when` expressions statically using built-in host partitions (`target`, `os`, `arch`, `libc`).
 * - **Monotone additive feature union**: additive features cannot be negated in `when` guards
 *   (negative platform predicates like `!os:win32` remain allowed), and version constraints
 *   narrow order-independently.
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
  /** Override host platform detection (for testing / cross-platform planning). */
  hostEnv?: HostEnvironment;
}

/**
 * Filters index entries for market catalog display according to flat atomic `keywords`
 * (`"internal"` and `"target:<triple-or-alias>"`). Display-only: never blocks installation.
 */
export function filterMarketEntries(
  entries: readonly IndexDocumentEntry[],
  options: FilterMarketEntriesOptions = {},
): IndexDocumentEntry[] {
  const showInternal = options.showInternal === true;
  const showAllTargets = options.showAllTargets === true;
  const hostTriple = currentHostTargetTriple(options.hostEnv);

  return entries.filter((entry) => {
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
 * Checks whether a set of `=v` / `>=v` / `>v` constraints has a non-empty mathematical
 * intersection:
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

const MAX_SEARCH_STEPS = 4096;
/** Sentinel requester for caller-supplied root constraints (cannot collide with any npm package name, including `"root"`). */
const CALLER_REQUESTER = "<root>";

/** Collects all installable candidate `(entry, channel)` pairs for `name` satisfying `constraints`, highest SemVer first. */
function collectCandidateChannels(
  entries: readonly IndexDocumentEntry[],
  name: string,
  constraints: readonly ParsedDepVersionConstraint[],
  mirrors: readonly PluginProxyRule[] | undefined,
): {
  candidates: Array<{ entry: IndexDocumentEntry; channel: IndexChannel }>;
  emptyError: FeatureResolveError | null;
} {
  const byName = entries.filter((e) => e.name === name);
  const pool = byName
    .filter(
      (e) =>
        isValidDepPackageSpecifier(`${e.name}@${e.version}`) &&
        constraints.every((c) => satisfiesDepConstraint(e.version, c)),
    )
    .sort((a, b) => compareSemver(b.version, a.version));
  const label =
    constraints.length > 0
      ? `${name} (${normalizeConstraints(constraints).map(formatDepConstraint).join(", ")})`
      : name;
  if (pool.length === 0) {
    return {
      candidates: [],
      emptyError: new FeatureResolveError(`plugin ${label} was not found in the plugin index`),
    };
  }
  const rewrite =
    mirrors !== undefined && mirrors.length > 0
      ? (u: string) => pluginProxyMirrors(u, mirrors)
      : undefined;
  const candidates: Array<{ entry: IndexDocumentEntry; channel: IndexChannel }> = [];
  const seenVersions = new Set<string>();
  let lastFault: string | null = null;
  for (const entry of pool) {
    if (seenVersions.has(entry.version)) continue;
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
    seenVersions.add(entry.version);
    candidates.push({ entry, channel });
  }
  if (candidates.length === 0) {
    return {
      candidates: [],
      emptyError: new FeatureResolveError(
        lastFault ?? `plugin ${label} has no installable release channel in the plugin index`,
      ),
    };
  }
  return { candidates, emptyError: null };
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

  interface AssignedEntry {
    entry: IndexDocumentEntry;
    channel: IndexChannel;
    table: PluginTable | null;
  }

  interface EvaluatedDep {
    name: string;
    constraint: ParsedDepVersionConstraint;
    features: readonly string[];
  }

  const tableCache = new Map<string, PluginTable | null>();
  const loadTable = async (entry: IndexDocumentEntry): Promise<PluginTable | null> => {
    const cacheKey = `${entry.name}@${entry.version}`;
    if (tableCache.has(cacheKey)) return tableCache.get(cacheKey)!;
    if (entry.ifaces === undefined && entry.ifacesIntegrity === undefined) {
      tableCache.set(cacheKey, null);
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
    let parsed: PluginTable;
    try {
      parsed = parsePluginIfaceTable(text, `${cacheKey} ifaces.json`);
    } catch (err) {
      throw new FeatureResolveError(
        `${cacheKey}: invalid ifaces.json: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    tableCache.set(cacheKey, parsed);
    return parsed;
  };

  const depsEvalCache = new Map<
    string,
    { ok: true; deps: EvaluatedDep[] } | { ok: false; error: FeatureResolveError }
  >();
  const evalNodeDeps = async (
    entry: IndexDocumentEntry,
    table: PluginTable | null,
    activeFeatures: ReadonlySet<string>,
  ): Promise<{ ok: true; deps: EvaluatedDep[] } | { ok: false; error: FeatureResolveError }> => {
    const featKey = [...activeFeatures].sort().join(",");
    const cacheKey = `${entry.name}@${entry.version}#${featKey}`;
    const cached = depsEvalCache.get(cacheKey);
    if (cached !== undefined) return cached;

    const declaredConfig = new Set<string>();
    const guardEnabled = new Set<string>(activeFeatures);
    for (const [feat, meta] of Object.entries(table?.features ?? {})) {
      if (meta.kind === "config") {
        declaredConfig.add(feat);
        if (meta.default === true) guardEnabled.add(feat);
      }
    }
    const matchedDeps: EvaluatedDep[] = [];
    for (const dep of table?.deps ?? []) {
      let matched = true;
      if (dep.when !== undefined) {
        try {
          const ast = parseFeatureExpr(dep.when);
          assertNoNegatedAdditive(
            ast,
            `${entry.name}@${entry.version} dep ${dep.package}`,
            declaredConfig,
          );
          matched = await evaluateFeatureExpr(ast, {
            enabledFeatures: guardEnabled,
            checkPartition: (ns, value) => partitionEvaluator.checkPartition(ns, value),
          });
        } catch (err) {
          if (err instanceof FeatureResolveError) {
            const fail = { ok: false as const, error: err };
            depsEvalCache.set(cacheKey, fail);
            return fail;
          }
          throw err;
        }
      }
      if (!matched) continue;
      if (!isValidDepPackageName(dep.package)) {
        const fail = {
          ok: false as const,
          error: new FeatureResolveError(
            `${entry.name}@${entry.version}: invalid dep package name ${JSON.stringify(dep.package)}`,
          ),
        };
        depsEvalCache.set(cacheKey, fail);
        return fail;
      }
      const parsedConstraint = parseDepVersionConstraint(dep.version);
      if (parsedConstraint === null) {
        const fail = {
          ok: false as const,
          error: new FeatureResolveError(
            `${entry.name}@${entry.version}: dep ${dep.package} has invalid version constraint ${JSON.stringify(dep.version)}`,
          ),
        };
        depsEvalCache.set(cacheKey, fail);
        return fail;
      }
      matchedDeps.push({
        name: dep.package,
        constraint: parsedConstraint,
        features: dep.features ?? [],
      });
    }
    const ok = { ok: true as const, deps: matchedDeps };
    depsEvalCache.set(cacheKey, ok);
    return ok;
  };

  interface SolvedState {
    status: "solved";
    assigned: ReadonlyMap<string, AssignedEntry>;
    order: string[];
    activeFeatures: Map<string, Set<string>>;
    requiredBy: Map<string, Set<string>>;
    dependencies: Map<string, Set<string>>;
  }

  interface ConflictState {
    status: "conflict";
    error: FeatureResolveError;
    conflictSet: Set<string>;
  }

  interface BranchState {
    status: "branch";
    pkg: string;
    candidates: Array<{ entry: IndexDocumentEntry; channel: IndexChannel }>;
    requesters: Set<string>;
  }

  /**
   * Monotonically propagates additive features, active dependency edges, constraints, and cycle
   * checks across a partial assignment `assigned`, then either returns a complete acyclic plan,
   * a sound conflict set for conflict-directed backjumping, or the most-constrained unassigned
   * package (MRV, tie-broken alphabetically by package name) to branch on next.
   */
  const evaluateState = async (
    assigned: ReadonlyMap<string, AssignedEntry>,
  ): Promise<SolvedState | ConflictState | BranchState> => {
    const activeFeatures = new Map<string, Set<string>>();
    const requiredBy = new Map<string, Set<string>>();
    const dependencies = new Map<string, Set<string>>();
    const constraints = new Map<string, Map<string, Set<string>>>();
    const featureRequesters = new Map<string, Set<string>>();
    const reachable = new Set<string>();
    const worklist: string[] = [];
    const queued = new Set<string>();

    const enqueue = (name: string) => {
      if (!queued.has(name)) {
        queued.add(name);
        worklist.push(name);
      }
    };

    const addToSetMap = (map: Map<string, Set<string>>, key: string, value: string) => {
      let set = map.get(key);
      if (set === undefined) {
        set = new Set();
        map.set(key, set);
      }
      set.add(value);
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

    const withFeatureCauses = (seeds: Iterable<string>): Set<string> => {
      const out = new Set<string>();
      const queue: string[] = [];
      for (const s of seeds) {
        if (s === CALLER_REQUESTER || out.has(s)) continue;
        out.add(s);
        queue.push(s);
      }
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const req of featureRequesters.get(cur) ?? []) {
          if (req === CALLER_REQUESTER || out.has(req)) continue;
          out.add(req);
          queue.push(req);
        }
      }
      return out;
    };

    const formatRequester = (r: string): string => (r === CALLER_REQUESTER ? "root" : r);

    const initAssignedNode = (name: string): AssignedEntry => {
      const a = assigned.get(name)!;
      if (!activeFeatures.has(name)) {
        const defaults = new Set<string>();
        for (const [feat, meta] of Object.entries(a.table?.features ?? {})) {
          if (meta.kind === "additive" && meta.default === true) defaults.add(feat);
        }
        activeFeatures.set(name, defaults);
      }
      if (!dependencies.has(name)) dependencies.set(name, new Set());
      if (!requiredBy.has(name)) requiredBy.set(name, new Set());
      return a;
    };

    const rootAssigned = initAssignedNode(rootName);
    if (rootVersion !== undefined) {
      recordConstraint(rootName, { op: "=", version: rootVersion }, CALLER_REQUESTER);
    }
    const rootDeclaredAdditive = new Set(
      Object.entries(rootAssigned.table?.features ?? {})
        .filter(([, meta]) => meta.kind === "additive")
        .map(([feat]) => feat),
    );
    for (const feat of requestedRootFeatures) {
      if (!rootDeclaredAdditive.has(feat)) {
        return {
          status: "conflict",
          error: new FeatureResolveError(
            `${rootAssigned.entry.name}@${rootAssigned.entry.version} does not declare additive feature '${feat}'`,
          ),
          conflictSet: new Set([rootName]),
        };
      }
      activeFeatures.get(rootName)!.add(feat);
    }
    reachable.add(rootName);
    enqueue(rootName);

    while (worklist.length > 0) {
      if (Date.now() > deadline) {
        throw new FeatureResolveError("plugin install plan resolution exceeded its time budget");
      }
      const currentName = worklist.shift()!;
      queued.delete(currentName);
      const current = assigned.get(currentName)!;
      const evalResult = await evalNodeDeps(
        current.entry,
        current.table,
        activeFeatures.get(currentName)!,
      );
      if (!evalResult.ok) {
        return {
          status: "conflict",
          error: evalResult.error,
          conflictSet: withFeatureCauses([currentName]),
        };
      }
      for (const dep of evalResult.deps) {
        addToSetMap(dependencies, currentName, dep.name);
        addToSetMap(requiredBy, dep.name, currentName);
        if (dep.name !== rootName) {
          recordConstraint(dep.name, dep.constraint, currentName);
        }
        if (dep.features.length > 0) {
          addToSetMap(featureRequesters, dep.name, currentName);
        }
        if (assigned.has(dep.name)) {
          const target = initAssignedNode(dep.name);
          const declaredAdditive = new Set(
            Object.entries(target.table?.features ?? {})
              .filter(([, meta]) => meta.kind === "additive")
              .map(([feat]) => feat),
          );
          let changed = !reachable.has(dep.name);
          reachable.add(dep.name);
          const targetActive = activeFeatures.get(dep.name)!;
          for (const feat of dep.features) {
            if (!declaredAdditive.has(feat)) {
              return {
                status: "conflict",
                error: new FeatureResolveError(
                  `${target.entry.name}@${target.entry.version} does not declare additive feature '${feat}'`,
                ),
                conflictSet: withFeatureCauses([dep.name, currentName]),
              };
            }
            if (!targetActive.has(feat)) {
              targetActive.add(feat);
              changed = true;
            }
          }
          if (changed) enqueue(dep.name);
        }
      }
    }

    // 1. Deterministic iterative post-order DFS over reachable assigned nodes: detects cycles
    //    immediately and produces the dependencies-first topological order when solved.
    const order: string[] = [];
    const dfsState = new Map<string, "visiting" | "done">();
    const frames: Array<{ name: string; deps: string[]; index: number }> = [
      {
        name: rootName,
        deps: [...(dependencies.get(rootName) ?? [])].filter((d) => reachable.has(d)).sort(),
        index: 0,
      },
    ];
    dfsState.set(rootName, "visiting");
    while (frames.length > 0) {
      const top = frames[frames.length - 1]!;
      if (top.index < top.deps.length) {
        const next = top.deps[top.index++]!;
        const st = dfsState.get(next);
        if (st === "done") continue;
        if (st === "visiting") {
          const start = frames.findIndex((f) => f.name === next);
          const cycleNodes = frames.slice(start).map((f) => f.name);
          const chain = [...cycleNodes, next].join(" -> ");
          return {
            status: "conflict",
            error: new FeatureResolveError(`cyclic plugin dependency detected: ${chain}`),
            conflictSet: withFeatureCauses(cycleNodes),
          };
        }
        dfsState.set(next, "visiting");
        frames.push({
          name: next,
          deps: [...(dependencies.get(next) ?? [])].filter((d) => reachable.has(d)).sort(),
          index: 0,
        });
      } else {
        frames.pop();
        dfsState.set(top.name, "done");
        order.push(top.name);
      }
    }

    // 2. Verify all discovered version constraints are mutually compatible and satisfied by every
    //    already-assigned package version (checked in deterministic package-name order).
    for (const pkg of [...constraints.keys()].sort()) {
      const constraintMap = constraints.get(pkg)!;
      const parsedEntries = [...constraintMap.entries()].map(([raw, reqs]) => ({
        raw,
        parsed: parseDepVersionConstraint(raw)!,
        reqs,
      }));
      const allReqs = new Set<string>();
      for (const e of parsedEntries) {
        for (const r of e.reqs) allReqs.add(r);
      }
      if (!areConstraintsCompatible(parsedEntries.map((e) => e.parsed))) {
        const detail = [...constraintMap.entries()]
          .map(
            ([v, reqs]) => `${v} (required by ${[...reqs].map(formatRequester).sort().join(", ")})`,
          )
          .join(" vs ");
        return {
          status: "conflict",
          error: new FeatureResolveError(`conflicting versions for ${pkg}: ${detail}`),
          conflictSet: withFeatureCauses(allReqs),
        };
      }
      const assignedNode = assigned.get(pkg);
      if (
        assignedNode !== undefined &&
        !parsedEntries.every((e) => satisfiesDepConstraint(assignedNode.entry.version, e.parsed))
      ) {
        const parts = [...constraintMap.entries()].map(
          ([v, reqs]) => `${v} (required by ${[...reqs].map(formatRequester).sort().join(", ")})`,
        );
        const detail = `=${assignedNode.entry.version} (selected) vs ${parts.join(" vs ")}`;
        return {
          status: "conflict",
          error: new FeatureResolveError(`conflicting versions for ${pkg}: ${detail}`),
          conflictSet: withFeatureCauses([pkg, ...allReqs]),
        };
      }
    }

    // 3. Collect unassigned required packages and select the most constrained (MRV, alphabetical
    //    tie-break) so unit propagation runs before branching and expansion is sibling-order
    //    invariant.
    const unassigned = [...requiredBy.keys()].filter((pkg) => !assigned.has(pkg)).sort();
    if (unassigned.length === 0) {
      return {
        status: "solved",
        assigned,
        order,
        activeFeatures,
        requiredBy,
        dependencies,
      };
    }

    let best: BranchState | null = null;
    for (const pkg of unassigned) {
      const constraintMap = constraints.get(pkg);
      const parsedList =
        constraintMap !== undefined
          ? normalizeConstraints(
              [...constraintMap.keys()].map((raw) => parseDepVersionConstraint(raw)!),
            )
          : [];
      const { candidates, emptyError } = collectCandidateChannels(
        options.entries,
        pkg,
        parsedList,
        options.mirrors,
      );
      const reqSeeds = new Set<string>(requiredBy.get(pkg) ?? []);
      if (constraintMap !== undefined) {
        for (const reqs of constraintMap.values()) {
          for (const r of reqs) reqSeeds.add(r);
        }
      }
      for (const r of featureRequesters.get(pkg) ?? []) reqSeeds.add(r);
      const requesters = withFeatureCauses(reqSeeds);
      if (candidates.length === 0) {
        return {
          status: "conflict",
          error:
            emptyError ??
            new FeatureResolveError(`plugin ${pkg} was not found in the plugin index`),
          conflictSet: requesters,
        };
      }
      if (best === null || candidates.length < best.candidates.length) {
        best = { status: "branch", pkg, candidates, requesters };
      }
    }
    return best!;
  };

  let searchSteps = 0;
  let firstFailure: FeatureResolveError | null = null;
  const recordFailure = (err: FeatureResolveError) => {
    if (firstFailure === null) firstFailure = err;
  };
  const consumeSearchStep = () => {
    if (Date.now() > deadline) {
      throw new FeatureResolveError("plugin install plan resolution exceeded its time budget");
    }
    searchSteps += 1;
    if (searchSteps > MAX_SEARCH_STEPS) {
      throw new FeatureResolveError("plugin install plan resolution exceeded its search budget");
    }
  };

  const search = async (
    assigned: ReadonlyMap<string, AssignedEntry>,
  ): Promise<SolvedState | { status: "conflict"; conflictSet: Set<string> }> => {
    consumeSearchStep();

    const state = await evaluateState(assigned);
    if (state.status === "solved") return state;
    if (state.status === "conflict") {
      recordFailure(state.error);
      return { status: "conflict", conflictSet: state.conflictSet };
    }

    const combinedConflicts = new Set<string>();
    for (const cand of state.candidates) {
      let table: PluginTable | null;
      try {
        table = await loadTable(cand.entry);
      } catch (err) {
        if (err instanceof FeatureResolveError) {
          consumeSearchStep();
          recordFailure(err);
          combinedConflicts.add(state.pkg);
          continue;
        }
        throw err;
      }
      const nextAssigned = new Map(assigned);
      nextAssigned.set(state.pkg, { entry: cand.entry, channel: cand.channel, table });
      const sub = await search(nextAssigned);
      if (sub.status === "solved") return sub;
      if (!sub.conflictSet.has(state.pkg)) {
        return sub;
      }
      for (const c of sub.conflictSet) combinedConflicts.add(c);
    }

    combinedConflicts.delete(state.pkg);
    for (const r of state.requesters) combinedConflicts.add(r);
    return { status: "conflict", conflictSet: combinedConflicts };
  };

  const rootConstraints: ParsedDepVersionConstraint[] =
    rootVersion !== undefined ? [{ op: "=", version: rootVersion }] : [];
  const { candidates: rootCandidates, emptyError: rootEmptyError } = collectCandidateChannels(
    options.entries,
    rootName,
    rootConstraints,
    options.mirrors,
  );
  if (rootCandidates.length === 0) {
    throw (
      rootEmptyError ??
      new FeatureResolveError(`plugin ${rootName} was not found in the plugin index`)
    );
  }

  let solved: SolvedState | null = null;
  for (const rootCand of rootCandidates) {
    let table: PluginTable | null;
    try {
      table = await loadTable(rootCand.entry);
    } catch (err) {
      if (err instanceof FeatureResolveError) {
        consumeSearchStep();
        recordFailure(err);
        continue;
      }
      throw err;
    }
    const res = await search(
      new Map([[rootName, { entry: rootCand.entry, channel: rootCand.channel, table }]]),
    );
    if (res.status === "solved") {
      solved = res;
      break;
    }
  }

  if (Date.now() > deadline) {
    throw new FeatureResolveError("plugin install plan resolution exceeded its time budget");
  }
  if (solved === null) {
    throw firstFailure ?? new FeatureResolveError(`plugin ${rootName} could not be resolved`);
  }

  const rootEntry = solved.assigned.get(rootName)!.entry;
  const items: InstallPlanItem[] = solved.order.map((name) => {
    const node = solved.assigned.get(name)!;
    const declaresModules =
      node.table !== null &&
      node.table.plugin.modules.length + node.table.plugin.replaces.length > 0;
    return {
      name: node.entry.name,
      version: node.entry.version,
      entry: node.entry,
      channel: node.channel,
      ...(node.entry.ifacesIntegrity !== undefined
        ? { ifacesIntegrity: node.entry.ifacesIntegrity }
        : {}),
      table: node.table,
      activeFeatures: [...(solved.activeFeatures.get(name) ?? [])].sort(),
      isRoot: name === rootName,
      requiredBy: [...(solved.requiredBy.get(name) ?? [])].sort(),
      dependencies: [...(solved.dependencies.get(name) ?? [])].sort(),
      declaresModules,
    };
  });

  return {
    root: {
      name: rootEntry.name,
      version: rootEntry.version,
      requestedFeatures: requestedRootFeatures,
    },
    hostTargetTriple,
    items,
  };
}
