/**
 * Two-layer `@Module` Test Main and lift-chain composition over `@prismshadow/penguin-core/kernel`.
 *
 * Layer 1 (once per worker): boots `TestHostModule` together with every registered `*TestModule`
 * class (`@Module()` + `@Bind("<env>")`) to collect `TestEnricher` blueprints for an env name,
 * then sorts them in a deterministic topological order derived from `ifaces.json` module edges
 * and workspace `package.json` dependencies condensed via Tarjan's SCC algorithm.
 *
 * Layer 2 (once per test, or per file): `withEnv()` wraps Vitest's `test.extend` to hand each
 * test a lazy temp root and automatic teardown while merging minimal system-edge replacements
 * in topological order (host-supplied overrides win last).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "vitest";
import {
  bootModules,
  moduleMetaOf,
  type IfaceTable,
  type ModuleClass,
  type ModuleDef,
  type ModuleTree,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import { lazyTempRoot, type LazyTempRoot } from "./edges/temp-root.js";

// Read kernel metadata stored on classes via Symbol.for keys so packages/testing stays
// decoupled from packages/core source internals (matching packages/core/src/kernel/decorators.ts).
const KERNEL_META = Symbol.for("@prismshadow/penguin-core/kernel:meta");
const KERNEL_FIELDS = Symbol.for("@prismshadow/penguin-core/kernel:fields");
interface KernelMeta {
  readonly name: string;
  readonly kind: "module" | "component";
  readonly children?: ReadonlyArray<ModuleClass>;
}
interface KernelFields {
  readonly use: Map<string, ModuleClass | undefined>;
  readonly provide: Set<string>;
  readonly bind: Map<string, string>;
}
function metaOf(cls: ModuleClass): KernelMeta | undefined {
  return Object.hasOwn(cls, KERNEL_META)
    ? (cls as unknown as Record<symbol, KernelMeta>)[KERNEL_META]
    : undefined;
}
function fieldsOf(cls: ModuleClass): KernelFields {
  const holder = cls as unknown as Record<symbol, KernelFields | undefined>;
  if (!Object.hasOwn(cls, KERNEL_FIELDS)) {
    const f: KernelFields = { use: new Map(), provide: new Set(), bind: new Map() };
    Object.defineProperty(cls, KERNEL_FIELDS, { value: f, enumerable: false });
    return f;
  }
  return holder[KERNEL_FIELDS]!;
}

/** A single edge replacement pair understood by `moduleDefOf(..., { replacements })`. */
export type NodeReplacement = readonly [ModuleClass, object];

/** Blueprint contributed by a library or host `*TestModule` via `@Bind("<env>")`. */
export interface TestEnricher<Opts = Record<string, unknown>> {
  /** Workspace-relative domain name (e.g. `"library/auth"`, `"packages/server"`). */
  readonly domain: string;
  /** Real production `@Module`/`@Component` classes contributed by this domain. */
  readonly modules?: readonly ModuleClass[];
  /** Upstream `*TestModule` classes that should lift before this domain. */
  readonly deps?: readonly ModuleClass[];
  /** Minimal system-edge replacements owned by this domain. */
  readonly edgeReplacements?: (
    opts: Opts,
    ctx: { readonly root?: string },
  ) => ReadonlyArray<NodeReplacement>;
  /** Optional per-test setup hook invoked only when the test accesses the host root. */
  readonly setup?: (ctx: { readonly root: string }) => void | Promise<void>;
}

/** Resolved blueprint list returned by Layer 1 boot for one named environment. */
export interface LiftChain<Opts = Record<string, unknown>> {
  readonly env: string;
  readonly tree: ModuleTree;
  /** Enrichers ordered bottom-up in deterministic topological order. */
  readonly enrichers: ReadonlyArray<TestEnricher<Opts>>;
  /** Real domain module classes collected in topological order (deduplicated). */
  readonly modules: ReadonlyArray<ModuleClass>;
}

/** Options for {@link composeLiftChain}. */
export interface ComposeLiftChainOptions {
  /** Repository root used to read `ifaces.json` and workspace `package.json` graphs. */
  readonly repoRoot?: string;
}

const TEST_HOST_NAME = "TestHostModule";
const TEST_ENVS_SLOT = `${TEST_HOST_NAME}.envs`;
const NO_RESOURCES: Resources = {
  register: () => () => {},
  claim: () => undefined,
};

/** Synthetic `IfaceTable` declaring `TestHostModule.envs` so Layer 1 needs no `gen:ifaces`. */
const TEST_HOST_IFACES: IfaceTable = {
  ifaces: {
    "penguin-testing#TestHostApi": {
      name: "TestHostApi",
      methods: {},
      slots: {
        envs: {
          data: { env: "string" },
          code: { opaque: "penguin-testing#TestEnricher" },
        },
      },
    },
  },
  types: {},
};

/**
 * Inspect a `@Module()` class whose `@Bind("<env>")` fields hold {@link TestEnricher} values
 * and return its kernel {@link ModuleDef} contributing each binding to `TestHostModule.envs`.
 */
export function testModuleDefOf(cls: ModuleClass, includeChildren = true): ModuleDef {
  const meta = metaOf(cls);
  if (meta === undefined) {
    throw new Error(`${cls.name}: test module must be decorated with @Module()`);
  }
  const instance = new (cls as unknown as new () => Record<string, unknown>)();
  const fields = fieldsOf(cls);
  const entries: Array<{ id: string; env: string }> = [];
  const bind: Record<string, unknown> = {};

  for (const [field, envName] of fields.bind.entries()) {
    const value = instance[field];
    if (value === undefined) continue;
    const id = `${meta.name}.${field}.${envName}`;
    entries.push({ id, env: envName });
    bind[id] = value;
  }

  const childDefs = includeChildren
    ? (meta.children ?? []).map((child) => testModuleDefOf(child, true))
    : [];
  return {
    manifest: {
      name: meta.name,
      requires: {},
      provides: {},
      contributes: entries.length > 0 ? { [TEST_ENVS_SLOT]: entries } : {},
      children: childDefs.map((c) => c.manifest.name),
    },
    children: childDefs,
    create: () => ({ api: {}, bind }),
  };
}

/**
 * Flatten a `@Module()` test-module class and all its transitive `children` and `TestEnricher.deps`
 * into a deduplicated list of `*TestModule` classes.
 */
function collectTestModuleClasses(roots: readonly ModuleClass[], env: string): ModuleClass[] {
  const seen = new Set<ModuleClass>();
  const out: ModuleClass[] = [];

  const visit = (cls: ModuleClass): void => {
    if (seen.has(cls)) return;
    seen.add(cls);
    const meta = metaOf(cls);
    if (meta === undefined) {
      throw new Error(`${cls.name}: test module must be decorated with @Module()`);
    }
    for (const child of meta.children ?? []) visit(child);
    const instance = new (cls as unknown as new () => Record<string, unknown>)();
    const fields = fieldsOf(cls);
    for (const [field, fieldEnv] of fields.bind.entries()) {
      if (fieldEnv !== env) continue;
      const enricher = instance[field] as TestEnricher | undefined;
      for (const dep of enricher?.deps ?? []) visit(dep);
    }
    out.push(cls);
  };

  for (const root of roots) visit(root);
  return out;
}

/** Build a root `TestHostModule` definition over the flattened list of `*TestModule` classes. */
export function testHostDefOf(roots: readonly ModuleClass[], env = "default"): ModuleDef {
  const classes = collectTestModuleClasses(roots, env);
  const childDefs = classes.map((cls) => testModuleDefOf(cls, false));
  return {
    manifest: {
      name: TEST_HOST_NAME,
      requires: {},
      provides: { host: "penguin-testing#TestHostApi" },
      contributes: {},
      children: childDefs.map((c) => c.manifest.name),
    },
    children: childDefs,
    create: (ctx) => ({
      api: { host: { envs: ctx.contributions.envs ?? [] } },
    }),
  };
}

interface WorkspaceGraph {
  /** domain (e.g. "library/auth") -> direct dependency domains. */
  deps: Map<string, Set<string>>;
}

function readWorkspaceGraph(repoRoot: string): WorkspaceGraph {
  const deps = new Map<string, Set<string>>();
  const nameToDomain = new Map<string, string>();
  const manifests: Array<{ domain: string; pkg: Record<string, unknown> }> = [];

  for (const group of ["library", "packages"]) {
    const groupDir = join(repoRoot, group);
    if (!existsSync(groupDir)) continue;
    for (const ent of readdirSync(groupDir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const pkgPath = join(groupDir, ent.name, "package.json");
      if (!existsSync(pkgPath)) continue;
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, unknown>;
        const domain = `${group}/${ent.name}`;
        if (typeof pkg.name === "string") nameToDomain.set(pkg.name, domain);
        manifests.push({ domain, pkg });
        deps.set(domain, new Set());
      } catch {
        // Ignore unreadable manifests.
      }
    }
  }

  for (const { domain, pkg } of manifests) {
    const target = deps.get(domain)!;
    const allDeps = {
      ...(pkg.dependencies as Record<string, string> | undefined),
      ...(pkg.peerDependencies as Record<string, string> | undefined),
    };
    for (const depName of Object.keys(allDeps)) {
      const depDomain = nameToDomain.get(depName);
      if (depDomain !== undefined && depDomain !== domain) target.add(depDomain);
    }
  }

  // Enrich with ifaces.json module requires -> provides / contributes edges when available.
  const serverIfacesPath = join(repoRoot, "packages/server/src/ifaces.json");
  if (existsSync(serverIfacesPath)) {
    try {
      const table = JSON.parse(readFileSync(serverIfacesPath, "utf8")) as {
        modules?: Record<
          string,
          {
            requires?: Record<string, { iface?: string; from?: string }>;
            provides?: Record<string, string>;
            contributes?: Record<string, unknown>;
          }
        >;
      };
      const libModuleOwner = new Map<string, string>();
      const libDir = join(repoRoot, "library");
      if (existsSync(libDir)) {
        for (const ent of readdirSync(libDir, { withFileTypes: true })) {
          if (!ent.isDirectory()) continue;
          const ifacesPath = join(libDir, ent.name, "ifaces.json");
          if (!existsSync(ifacesPath)) continue;
          const libTable = JSON.parse(readFileSync(ifacesPath, "utf8")) as {
            modules?: Record<string, unknown>;
          };
          for (const modName of Object.keys(libTable.modules ?? {})) {
            libModuleOwner.set(modName, `library/${ent.name}`);
          }
        }
      }
      for (const [modName, mod] of Object.entries(table.modules ?? {})) {
        const owner = libModuleOwner.get(modName);
        if (owner === undefined) continue;
        const ownerDeps = deps.get(owner);
        if (ownerDeps === undefined) continue;
        for (const req of Object.values(mod.requires ?? {})) {
          const fromOwner = req.from !== undefined ? libModuleOwner.get(req.from) : undefined;
          if (fromOwner !== undefined && fromOwner !== owner) ownerDeps.add(fromOwner);
        }
        for (const slotKey of Object.keys(mod.contributes ?? {})) {
          const targetMod = slotKey.split(".")[0];
          const targetOwner = targetMod !== undefined ? libModuleOwner.get(targetMod) : undefined;
          if (targetOwner !== undefined && targetOwner !== owner) ownerDeps.add(targetOwner);
        }
      }
    } catch {
      // Malformed or stale ifaces.json falls back to package.json edges.
    }
  }

  return { deps };
}

/**
 * Compute a deterministic bottom-up topological rank for every domain using Tarjan's SCC
 * algorithm over dependencies, breaking ties lexically (and keeping `packages/*` hosts last).
 */
export function sortDomainsTopologically(
  domains: readonly string[],
  graph: WorkspaceGraph,
): string[] {
  const unique = [...new Set(domains)].sort();
  const domainSet = new Set(unique);

  const adj = new Map<string, string[]>();
  for (const d of unique) {
    const raw = [...(graph.deps.get(d) ?? [])].filter((x) => domainSet.has(x) && x !== d).sort();
    adj.set(d, raw);
  }

  let nextIdx = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];

  const strongConnect = (v: string): void => {
    indices.set(v, nextIdx);
    lowlink.set(v, nextIdx);
    nextIdx += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc: string[] = [];
      while (true) {
        const w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
        if (w === v) break;
      }
      scc.sort();
      sccs.push(scc);
    }
  };

  for (const d of unique) {
    if (!indices.has(d)) strongConnect(d);
  }

  // Condense into DAG and emit in deterministic Kahn order (libraries before host packages).
  const sccOf = new Map<string, number>();
  sccs.forEach((scc, i) => {
    for (const d of scc) sccOf.set(d, i);
  });

  const sccDeps = sccs.map(() => new Set<number>());
  const sccDependents = sccs.map(() => new Set<number>());
  for (const d of unique) {
    const fromId = sccOf.get(d)!;
    for (const dep of adj.get(d) ?? []) {
      const toId = sccOf.get(dep)!;
      if (fromId !== toId) {
        sccDeps[fromId]!.add(toId);
        sccDependents[toId]!.add(fromId);
      }
    }
  }

  const cmpScc = (a: number, b: number): number => {
    const aHost = sccs[a]![0]!.startsWith("packages/") ? 1 : 0;
    const bHost = sccs[b]![0]!.startsWith("packages/") ? 1 : 0;
    if (aHost !== bHost) return aHost - bHost;
    return sccs[a]![0]!.localeCompare(sccs[b]![0]!);
  };

  const remaining = new Map<number, number>();
  const ready: number[] = [];
  for (let i = 0; i < sccs.length; i += 1) {
    remaining.set(i, sccDeps[i]!.size);
    if (sccDeps[i]!.size === 0) ready.push(i);
  }
  ready.sort(cmpScc);

  const ordered: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    ordered.push(...sccs[id]!);
    for (const next of sccDependents[id]!) {
      const r = remaining.get(next)! - 1;
      remaining.set(next, r);
      if (r === 0) {
        ready.push(next);
        ready.sort(cmpScc);
      }
    }
  }

  return ordered;
}

/**
 * Layer 1 boot: instantiate `TestHostModule` over `testModules`, collect all `TestEnricher`
 * bindings matching `env`, and return them sorted in deterministic topological order.
 */
export async function composeLiftChain<Opts = Record<string, unknown>>(
  testModules: readonly ModuleClass[],
  env = "default",
  options: ComposeLiftChainOptions = {},
): Promise<LiftChain<Opts>> {
  const repoRoot = resolve(options.repoRoot ?? process.cwd());
  const rootDef = testHostDefOf(testModules, env);
  const tree = await bootModules(rootDef, {
    ifaces: TEST_HOST_IFACES,
    resources: NO_RESOURCES,
  });

  const hostApi = tree.api<{
    envs: ReadonlyArray<{ id: string; from: string; data: { env: string }; code?: unknown }>;
  }>(TEST_HOST_NAME, "host");

  const matched = hostApi.envs
    .filter((entry) => entry.data.env === env && entry.code !== undefined)
    .map((entry) => entry.code as TestEnricher<Opts>);

  const graph = readWorkspaceGraph(repoRoot);
  // Fold explicit TestEnricher.deps edges into the graph as well.
  const allTestModules = collectTestModuleClasses(testModules, env);
  const moduleDomains = new Map<string, Set<string>>();
  for (const mod of allTestModules) {
    const meta = metaOf(mod);
    if (meta === undefined) continue;
    const inst = new (mod as unknown as new () => Record<string, unknown>)();
    for (const [field, fEnv] of fieldsOf(mod).bind.entries()) {
      if (fEnv !== env) continue;
      const bound = inst[field] as TestEnricher | undefined;
      if (bound?.domain !== undefined) {
        let domains = moduleDomains.get(meta.name);
        if (domains === undefined) {
          domains = new Set();
          moduleDomains.set(meta.name, domains);
        }
        domains.add(bound.domain);
      }
    }
  }
  for (const enricher of matched) {
    if (!graph.deps.has(enricher.domain)) graph.deps.set(enricher.domain, new Set());
    for (const depCls of enricher.deps ?? []) {
      const depMeta = moduleMetaOf(depCls);
      for (const depDomain of moduleDomains.get(depMeta.name) ?? []) {
        if (depDomain !== enricher.domain) {
          graph.deps.get(enricher.domain)!.add(depDomain);
        }
      }
    }
  }

  const order = sortDomainsTopologically(
    matched.map((e) => e.domain),
    graph,
  );
  const rank = new Map(order.map((domain, i) => [domain, i]));
  const enrichers = [...matched].sort(
    (a, b) => (rank.get(a.domain) ?? 0) - (rank.get(b.domain) ?? 0),
  );

  const moduleSet = new Set<ModuleClass>();
  for (const enricher of enrichers) {
    for (const cls of enricher.modules ?? []) moduleSet.add(cls);
  }

  return {
    env,
    tree,
    enrichers,
    modules: [...moduleSet],
  };
}

/**
 * Collect minimal system-edge replacements from a {@link LiftChain} in topological order.
 * Later enrichers (and host-level overrides) override earlier replacements for the same class.
 */
export function collectEdgeReplacements<Opts = Record<string, unknown>>(
  chain: LiftChain<Opts>,
  opts: Opts,
  ctx: { readonly root?: string } = {},
): NodeReplacement[] {
  const byClass = new Map<ModuleClass, object>();
  for (const enricher of chain.enrichers) {
    if (enricher.edgeReplacements === undefined) continue;
    for (const [cls, replacement] of enricher.edgeReplacements(opts, ctx)) {
      byClass.set(cls, replacement);
    }
  }
  return [...byClass.entries()];
}

/** Options for {@link withEnv}. */
export interface WithEnvOptions<Opts = Record<string, unknown>> {
  readonly repoRoot?: string;
  readonly scope?: "test" | "file";
  readonly defaults?: Opts;
  readonly beforeRemoveRoot?: (root: string) => Promise<void>;
}

/**
 * Bind a `@Module()` Test Main to Vitest's native `test.extend` fixture API.
 *
 * Layer 1 (`composeLiftChain`) runs lazily once per worker and is cached across tests.
 * Layer 2 creates an isolated lazy temp root per test (or per file) and cleans it up on teardown.
 */
export function withEnv<Opts = Record<string, unknown>>(
  hostModules: ModuleClass | readonly ModuleClass[],
  env = "default",
  options: WithEnvOptions<Opts> = {},
) {
  const roots = Array.isArray(hostModules) ? hostModules : [hostModules];
  let cached: Promise<LiftChain<Opts>> | undefined;
  const loadChain = (): Promise<LiftChain<Opts>> => {
    cached ??= composeLiftChain<Opts>(roots, env, {
      ...(options.repoRoot !== undefined ? { repoRoot: options.repoRoot } : {}),
    });
    return cached;
  };
  const scope = options.scope ?? "test";

  return test.extend<{
    liftChain: LiftChain<Opts>;
    tempRoot: LazyTempRoot;
    edgeReplacements: (overrides?: Partial<Opts>) => ReadonlyArray<NodeReplacement>;
  }>({
    liftChain: [
      async ({}, use) => {
        await use(await loadChain());
      },
      { scope: "worker" },
    ],
    tempRoot: [
      async ({ liftChain }, use) => {
        const handle = lazyTempRoot({
          onCreate: async (root) => {
            for (const enricher of liftChain.enrichers) {
              if (enricher.setup !== undefined) await enricher.setup({ root });
            }
          },
          ...(options.beforeRemoveRoot !== undefined
            ? { beforeRemove: options.beforeRemoveRoot }
            : {}),
        });
        try {
          await use(handle);
        } finally {
          await handle.remove();
        }
      },
      { scope },
    ],
    edgeReplacements: [
      async ({ liftChain, tempRoot }, use) => {
        const base = (options.defaults ?? {}) as Opts;
        await use((overrides?: Partial<Opts>) => {
          const opts = overrides !== undefined ? ({ ...base, ...overrides } as Opts) : base;
          const ctx = tempRoot.current !== null ? { root: tempRoot.current } : {};
          return collectEdgeReplacements(liftChain, opts, ctx);
        });
      },
      { scope },
    ],
  });
}
