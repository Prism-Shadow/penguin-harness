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
  isValidDepPackageSpecifier,
  isValidFeatureIdent,
  normalizeTargetValue,
  parseFeatureExpr,
  parsePluginIfaceTable,
  type FeatureExpr,
  type HostEnvironment,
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

/** Picks the matching index entry and release channel together in one step. */
function pickEntryAndChannel(
  entries: readonly IndexDocumentEntry[],
  name: string,
  version: string | undefined,
  mirrors: readonly PluginProxyRule[] | undefined,
): { entry: IndexDocumentEntry; channel: IndexChannel } {
  const byName = entries.filter((e) => e.name === name);
  const pool =
    version !== undefined
      ? byName.filter((e) => e.version === version)
      : byName
          .filter((e) => isValidDepPackageSpecifier(`${e.name}@${e.version}`))
          .sort((a, b) => compareSemver(b.version, a.version));
  if (pool.length === 0) {
    throw new FeatureResolveError(
      `plugin ${name}${version !== undefined ? `@${version}` : ""} was not found in the plugin index`,
    );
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
    lastFault ??
      `plugin ${name}${version !== undefined ? `@${version}` : ""} has no installable release channel in the plugin index`,
  );
}

function serializePins(pins: ReadonlyMap<string, string>): string {
  return [...pins.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}@${v}`)
    .join(",");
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
    pinnedVersion: string | undefined;
    entry: IndexDocumentEntry;
    channel: IndexChannel;
    ifacesIntegrity?: string;
    table: PluginTable | null;
    activeFeatures: Set<string>;
    requiredBy: Set<string>;
    dependencies: Set<string>;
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

  const runPass = async (
    selectedVersions: ReadonlyMap<string, string>,
  ): Promise<{
    rootNode: ResolvedNode | null;
    nodes: Map<string, ResolvedNode>;
    attemptedSelections: Map<string, string | undefined>;
    discoveredPins: Map<string, Map<string, Set<string>>>;
    cycleNodes: Set<string>;
    consistentAdj: Map<string, Set<string>>;
    deferredErrors: Error[];
  }> => {
    const nodes = new Map<string, ResolvedNode>();
    const attemptedSelections = new Map<string, string | undefined>();
    const rootDirectPins = new Map<string, string>();
    let rootExpanded = false;
    const resolvedEdges: Array<{
      from: string;
      to: string;
      requestedVersion: string | undefined;
    }> = [];
    const discoveredPins = new Map<string, Map<string, Set<string>>>();
    const deferredErrors: Error[] = [];
    const worklist: string[] = [];
    const queued = new Set<string>();
    const enqueue = (nodeName: string) => {
      if (!queued.has(nodeName)) {
        queued.add(nodeName);
        worklist.push(nodeName);
      }
    };

    const recordPin = (pkg: string, version: string, requester: string) => {
      let byVersion = discoveredPins.get(pkg);
      if (byVersion === undefined) {
        byVersion = new Map();
        discoveredPins.set(pkg, byVersion);
      }
      let requesters = byVersion.get(version);
      if (requesters === undefined) {
        requesters = new Set();
        byVersion.set(version, requesters);
      }
      requesters.add(requester);
    };

    const ensureNode = async (
      name: string,
      requestedVersion: string | undefined,
      requestedFeatures: readonly string[],
      parent: string | null,
    ): Promise<ResolvedNode | null> => {
      if (Date.now() > deadline) {
        throw new FeatureResolveError("plugin install plan resolution exceeded its time budget");
      }
      // Record non-root pins symmetrically; never let a transitive edge downgrade root.
      if (requestedVersion !== undefined && !(name === rootName && parent !== null)) {
        recordPin(name, requestedVersion, parent ?? "root");
      }

      // Version choice depends strictly on `selectedVersions` plus root's unambiguous direct
      // pins (never encounter-order transitive pins), so expansion is invariant under sibling order.
      const effectiveVersion = selectedVersions.get(name) ?? rootDirectPins.get(name);
      if (!attemptedSelections.has(name)) attemptedSelections.set(name, effectiveVersion);

      let node = nodes.get(name);
      if (node === undefined) {
        let picked: { entry: IndexDocumentEntry; channel: IndexChannel };
        let table: PluginTable | null;
        try {
          picked = pickEntryAndChannel(options.entries, name, effectiveVersion, options.mirrors);
          table = await loadTable(picked.entry);
        } catch (err) {
          // Candidate-scoped selection/fetch/parse errors are deferred until pins settle so a
          // sibling branch pinning a valid version supersedes a broken provisional candidate.
          if (err instanceof FeatureResolveError || err instanceof AssetIntegrityError) {
            if (parent === null) throw err;
            deferredErrors.push(err);
            return null;
          }
          throw err;
        }
        const { entry, channel } = picked;
        const declaredAdditive = new Set(
          Object.entries(table?.features ?? {})
            .filter(([, meta]) => meta.kind === "additive")
            .map(([feat]) => feat),
        );
        const initialActive = new Set<string>();
        for (const feat of requestedFeatures) {
          if (!declaredAdditive.has(feat)) {
            deferredErrors.push(
              new FeatureResolveError(
                `${entry.name}@${entry.version} does not declare additive feature '${feat}'`,
              ),
            );
          } else {
            initialActive.add(feat);
          }
        }
        for (const [feat, meta] of Object.entries(table?.features ?? {})) {
          if (meta.kind === "additive" && meta.default === true) initialActive.add(feat);
        }
        node = {
          name: entry.name,
          version: entry.version,
          pinnedVersion: effectiveVersion,
          entry,
          channel,
          ...(entry.ifacesIntegrity !== undefined
            ? { ifacesIntegrity: entry.ifacesIntegrity }
            : {}),
          table,
          activeFeatures: initialActive,
          requiredBy: new Set(),
          dependencies: new Set(),
        };
        nodes.set(name, node);
        enqueue(name);
      } else {
        const declaredAdditive = new Set(
          Object.entries(node.table?.features ?? {})
            .filter(([, meta]) => meta.kind === "additive")
            .map(([feat]) => feat),
        );
        for (const feat of requestedFeatures) {
          if (!declaredAdditive.has(feat)) {
            deferredErrors.push(
              new FeatureResolveError(
                `${node.name}@${node.version} does not declare additive feature '${feat}'`,
              ),
            );
            continue;
          }
          if (!node.activeFeatures.has(feat)) {
            node.activeFeatures.add(feat);
            enqueue(name);
          }
        }
      }

      if (parent !== null) node.requiredBy.add(parent);
      return node;
    };

    const rootNode = await ensureNode(rootName, rootVersion, requestedRootFeatures, null);
    while (worklist.length > 0) {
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
      const deps = node.table?.deps ?? [];
      const matchedDeps: Array<{
        name: string;
        version: string | undefined;
        features: readonly string[];
      }> = [];
      for (const dep of deps) {
        let matched = true;
        if (dep.when !== undefined) {
          try {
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
          } catch (err) {
            if (err instanceof FeatureResolveError) {
              deferredErrors.push(err);
              continue;
            }
            throw err;
          }
        }
        if (!matched) continue;
        const { name: childName, version: childVersion } = splitSpecifier(dep.package);
        matchedDeps.push({
          name: childName,
          version: childVersion,
          features: dep.features ?? [],
        });
      }
      if (node.name === rootName && !rootExpanded) {
        rootExpanded = true;
        const directByPkg = new Map<string, Set<string>>();
        for (const dep of matchedDeps) {
          if (dep.version === undefined) continue;
          let set = directByPkg.get(dep.name);
          if (set === undefined) {
            set = new Set();
            directByPkg.set(dep.name, set);
          }
          set.add(dep.version);
        }
        for (const [pkg, versions] of directByPkg) {
          if (versions.size === 1) {
            const [only] = versions;
            if (only !== undefined) rootDirectPins.set(pkg, only);
          }
        }
      }
      // Expand explicitly pinned dependencies before unpinned ones so direct exact pins
      // guide downstream resolution before provisional latest releases are fetched.
      for (const wantPinned of [true, false]) {
        for (const dep of matchedDeps) {
          if ((dep.version !== undefined) !== wantPinned) continue;
          const child = await ensureNode(dep.name, dep.version, dep.features, node.name);
          if (child !== null) {
            node.dependencies.add(child.name);
            resolvedEdges.push({
              from: node.name,
              to: child.name,
              requestedVersion: dep.version,
            });
          }
        }
      }
    }

    // Compute exact cycle membership on the completed pass graph using only edges consistent
    // with the currently loaded versions (100% independent of traversal order).
    const consistentAdj = new Map<string, Set<string>>();
    for (const edge of resolvedEdges) {
      const target = nodes.get(edge.to);
      if (target === undefined) continue;
      if (edge.requestedVersion !== undefined && edge.requestedVersion !== target.version) continue;
      let next = consistentAdj.get(edge.from);
      if (next === undefined) {
        next = new Set();
        consistentAdj.set(edge.from, next);
      }
      next.add(edge.to);
    }
    const cycleNodes = new Set<string>();
    for (const start of nodes.keys()) {
      const seen = new Set<string>();
      const queue = [...(consistentAdj.get(start) ?? [])];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (cur === start) {
          cycleNodes.add(start);
          break;
        }
        if (seen.has(cur)) continue;
        seen.add(cur);
        for (const nxt of consistentAdj.get(cur) ?? []) queue.push(nxt);
      }
    }

    return {
      rootNode,
      nodes,
      attemptedSelections,
      discoveredPins,
      cycleNodes,
      consistentAdj,
      deferredErrors,
    };
  };

  /** Nodes reachable from `root` in `adj` without stepping through `excluded`. */
  const reachableWithout = (
    adj: ReadonlyMap<string, ReadonlySet<string>>,
    root: string,
    excluded: string,
  ): Set<string> => {
    const reached = new Set<string>();
    if (root === excluded) return reached;
    const queue: string[] = [root];
    reached.add(root);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nxt of adj.get(cur) ?? []) {
        if (nxt === excluded || reached.has(nxt)) continue;
        reached.add(nxt);
        queue.push(nxt);
      }
    }
    return reached;
  };

  let selectedVersions = new Map<string, string>();
  if (rootVersion !== undefined) selectedVersions.set(rootName, rootVersion);
  const seenStates = new Set<string>([serializePins(selectedVersions)]);

  let pass = await runPass(selectedVersions);
  let restarts = 0;
  for (;;) {
    const nextPins = new Map<string, string>();
    if (rootVersion !== undefined) nextPins.set(rootName, rootVersion);
    const conflicts: Array<{ pkg: string; versions: Map<string, Set<string>> }> = [];
    let versionChanging = false;

    for (const [pkg, versionMap] of pass.discoveredPins) {
      if (pkg === rootName && rootVersion !== undefined) {
        const others = [...versionMap.keys()].filter((v) => v !== rootVersion);
        if (others.length > 0) {
          conflicts.push({ pkg, versions: versionMap });
          continue;
        }
      }
      let onlyVersion: string | undefined;
      if (versionMap.size > 1) {
        // When a package has competing pins, prefer a unique version demanded by requesters
        // that are both outside provisional cycles and reachable from root independently of
        // `pkg` (so provisional `pkg@latest` subgraphs cannot block narrowing to a valid pin).
        const independent =
          pass.rootNode !== null
            ? reachableWithout(pass.consistentAdj, pass.rootNode.name, pkg)
            : new Set<string>();
        const indepVersions = [...versionMap.entries()]
          .filter(([, reqs]) => [...reqs].some((r) => r === "root" || independent.has(r)))
          .map(([v]) => v);
        const strongVersions =
          indepVersions.length === 1
            ? indepVersions
            : [...versionMap.entries()]
                .filter(([, reqs]) =>
                  [...reqs].some(
                    (r) => r === "root" || (!pass.cycleNodes.has(r) && independent.has(r)),
                  ),
                )
                .map(([v]) => v);
        if (strongVersions.length === 1) {
          onlyVersion = strongVersions[0];
        } else {
          conflicts.push({ pkg, versions: versionMap });
          const retained = selectedVersions.get(pkg) ?? pass.nodes.get(pkg)?.version;
          if (retained !== undefined && versionMap.has(retained)) {
            nextPins.set(pkg, retained);
          }
          continue;
        }
      } else {
        [onlyVersion] = versionMap.keys();
      }
      if (onlyVersion !== undefined) {
        nextPins.set(pkg, onlyVersion);
        const currentNode = pass.nodes.get(pkg);
        const versionDiffers =
          (currentNode !== undefined && currentNode.version !== onlyVersion) ||
          (pass.attemptedSelections.has(pkg) && pass.attemptedSelections.get(pkg) !== onlyVersion);
        if (versionDiffers) {
          versionChanging = true;
        }
      }
    }

    // Distinguish withdrawn pins (no longer requested by ANY active edge) from contested pins
    // (still present in `pass.discoveredPins` with >1 conflicting version).
    const pinRemoved = [...selectedVersions.keys()].some(
      (k) => k !== rootName && !pass.discoveredPins.has(k),
    );

    // Recompute selections whenever any unambiguous pin changes a node's version OR a stale pin
    // disappeared (so retracted provisional constraints cannot keep a spurious conflict alive).
    if (versionChanging || pinRemoved) {
      restarts += 1;
      const key = serializePins(nextPins);
      if (restarts > Math.max(256, pass.nodes.size * 4) || seenStates.has(key)) {
        throw new FeatureResolveError("plugin version narrowing did not converge");
      }
      seenStates.add(key);
      selectedVersions = nextPins;
      pass = await runPass(selectedVersions);
      continue;
    }

    if (conflicts.length > 0) {
      const first = conflicts[0]!;
      const detail = [...first.versions.entries()]
        .map(([v, reqs]) => `${v} (required by ${[...reqs].sort().join(", ")})`)
        .join(" vs ");
      throw new FeatureResolveError(`conflicting versions for ${first.pkg}: ${detail}`);
    }

    if (pass.deferredErrors.length > 0) {
      throw pass.deferredErrors[0]!;
    }
    break;
  }
  if (Date.now() > deadline) {
    throw new FeatureResolveError("plugin install plan resolution exceeded its time budget");
  }
  if (pass.rootNode === null) {
    throw new FeatureResolveError(`plugin ${rootName} could not be resolved`);
  }
  const { rootNode, nodes } = pass;

  // Iterative post-order topological sort (dependencies-first) + final cycle guard.
  const order: string[] = [];
  const state = new Map<string, "visiting" | "done">();
  const frames: Array<{ name: string; deps: string[]; index: number }> = [
    { name: rootNode.name, deps: [...nodes.get(rootNode.name)!.dependencies].sort(), index: 0 },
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
      frames.push({ name: next, deps: [...nodes.get(next)!.dependencies].sort(), index: 0 });
    } else {
      frames.pop();
      state.set(top.name, "done");
      order.push(top.name);
    }
  }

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
      ...(node.ifacesIntegrity !== undefined ? { ifacesIntegrity: node.ifacesIntegrity } : {}),
      table: node.table,
      activeFeatures: [...node.activeFeatures].sort(),
      isRoot: node.name === rootNode.name,
      requiredBy: [...node.requiredBy].sort(),
      dependencies: [...node.dependencies].sort(),
      declaresModules,
    };
  });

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
