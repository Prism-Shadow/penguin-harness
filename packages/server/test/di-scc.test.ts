/**
 * The DI graph's cycles, as a ratchet: the server's module tree (src/platform.ts) is a
 * dependency graph — a group requires what another group exports, resolved through the
 * exports to the child that provides it — and a cycle means the groups on it stand in each
 * other's creation order. The kernel orders the creation by the same graph and would reject
 * a true deadlock, but a cycle is not one: each side reads the others only after all are
 * created, so it boots and then never goes away. This test is where the cycles are counted,
 * so they can only fall: it baselines the RESOLVED CYCLIC DIRECTED EDGES — an edge whose
 * source and target sit in one strongly connected component — so any edge added inside an
 * existing cycle fails here, while removing an edge or splitting a cycle never manufactures
 * an addition (the line it retires is deleted, see di-scc.baseline.txt).
 *
 * Every requirement is resolved the way the boot resolves it (kernel/check.ts): the module
 * `from` names, or — for a requirement that names none — the one visible module that
 * satisfies the required interface, a provider declaring the very interface winning over
 * one that merely has the shape. A requirement the boot would refuse is a broken tree, not
 * a skipped edge: unresolved or ambiguous, this test says so.
 *
 * The graph is read off the generated interface table (src/ifaces.json, which `pnpm test`
 * and `pnpm typecheck` regenerate before the suite runs): one node per child of the
 * platform root (a group), one edge per requirement its nodes declare, each resolved
 * through the provider module's exports to the group that owns the providing child. The
 * parent edges (a group's children) are folded into ownership and never join two groups.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { moduleDefOf, satisfies } from "@prismshadow/penguin-core/kernel";
import type {
  IfaceDecl,
  IfaceTable,
  ManifestTable,
  TypeTable,
} from "@prismshadow/penguin-core/kernel";
import { PlatformModule } from "../src/platform.js";
import table from "../src/ifaces.json" with { type: "json" };

const BASELINE = fileURLToPath(new URL("./di-scc.baseline.txt", import.meta.url));
const GENERATED = fileURLToPath(new URL("../src/ifaces.json", import.meta.url));

type ManifestRow = {
  name: string;
  requires?: Record<string, { iface: string; from?: string }>;
  provides?: Record<string, string>;
  children?: string[];
  exports?: string[];
};

/** The generated table, as this test reads it: manifests, interface declarations, types. */
const generated = table as unknown as {
  modules: ManifestTable;
  ifaces: Record<string, IfaceDecl>;
  types: TypeTable;
};
const manifestTable = generated.modules;
const manifests = manifestTable as unknown as Record<string, ManifestRow>;
/** The generated interface declarations, for resolving requirements the boot would resolve. */
const IFACES: IfaceTable = { ifaces: generated.ifaces ?? {}, types: generated.types ?? {} };

/** The platform root's children: the groups this test counts. */
const GROUPS = [...(manifests[PlatformModule.name]?.children ?? [])];
const ROOT = PlatformModule.name;

/** The group `node` belongs to: its nearest ancestor in the group list (`null` for the root's own providers, which need no group). */
function ownerOf(node: string): string | null {
  let cur: string | null = node;
  while (cur !== null && !GROUPS.includes(cur)) {
    cur = parentOf(cur);
  }
  return cur === ROOT ? null : cur;
}

function parentOf(node: string): string | null {
  for (const [name, m] of Object.entries(manifests)) {
    if ((m.children ?? []).includes(node)) return name;
  }
  return null;
}

/**
 * Where each node sits, as kernel/check.ts locates it: the modules it sees (its siblings,
 * its parent, and each ancestor's siblings — never another subtree's internals) and the
 * modules above it, which nothing may wire to.
 */
const LOCATED: Map<string, { visible: Set<string>; ancestors: Set<string> }> = (() => {
  const out = new Map<string, { visible: Set<string>; ancestors: Set<string> }>([
    [ROOT, { visible: new Set<string>(), ancestors: new Set<string>() }],
  ]);
  const walk = (node: string, inherited: readonly string[], above: readonly string[]): void => {
    const siblings = (manifests[node]?.children ?? []).filter(
      (c) => c !== "*" && manifests[c] !== undefined,
    );
    const aboveWithNode = [...above, node];
    for (const child of siblings) {
      out.set(child, {
        visible: new Set([...inherited, node, ...siblings]),
        ancestors: new Set(aboveWithNode),
      });
      walk(child, [...inherited, node, ...siblings], aboveWithNode);
    }
  };
  walk(ROOT, [], []);
  return out;
})();

/** Whose provide an exported alias really is: followed through the exports to the child that declares it. */
function resolveExport(module: string, alias: string): string {
  const seen = new Set<string>();
  let cur = module;
  for (;;) {
    if (seen.has(cur)) return cur;
    seen.add(cur);
    const m = manifests[cur];
    if (!m || !(m.exports ?? []).includes(alias)) return cur;
    const wanted = m.provides?.[alias];
    if (wanted === undefined) return cur;
    for (const child of m.children ?? []) {
      const cm = manifests[child];
      if (cm === undefined) continue;
      const hit = Object.entries(cm.provides ?? {}).find(([, decl]) => decl === wanted);
      if (hit !== undefined) return child;
    }
    return cur;
  }
}

/**
 * Whose provide a requirement is, as the boot resolves it (kernel/check.ts): the module
 * `from` names, or — for a requirement that names none — the one requirable module that
 * satisfies the required interface, a provider declaring the very interface winning over
 * one that merely has the shape. Returns the providing module and the alias it provides
 * the interface under; the caller resolves the exports the rest of the way to a group.
 */
function resolveRequirement(
  node: string,
  alias: string,
  req: { iface: string; from?: string },
): { module: string; alias: string } {
  if (req.from !== undefined) {
    if (manifests[req.from] === undefined) {
      throw new Error(
        `${node}: requirement '${alias}' wires to '${req.from}', which has no manifest`,
      );
    }
    return { module: req.from, alias };
  }
  const required = IFACES.ifaces[req.iface];
  if (required === undefined) {
    throw new Error(
      `${node}: requirement '${alias}' names '${req.iface}', which the generated table does not carry`,
    );
  }
  const seen = LOCATED.get(node);
  if (seen === undefined) {
    throw new Error(`${node}: no module of the platform tree — the ratchet cannot place it`);
  }
  const requirable = (from: string): boolean =>
    seen.visible.has(from) && !seen.ancestors.has(from);
  // Exact first (the boot's rule): a provider declaring the very interface wins, so the
  // structural scan only runs when nothing declares it.
  const declared: Array<{ module: string; alias: string }> = [];
  for (const from of seen.visible) {
    if (from === node || !requirable(from)) continue;
    for (const [pAlias, ref] of Object.entries(manifests[from]?.provides ?? {})) {
      if (ref === req.iface) declared.push({ module: from, alias: pAlias });
    }
  }
  if (declared.length === 1) return declared[0]!;
  if (declared.length > 1) {
    throw new Error(
      `${node}: requirement '${alias}' (${req.iface}) is ambiguous — ${declared.map((d) => d.module).join(", ")} all declare it; the boot would refuse it`,
    );
  }
  const matches: Array<{ module: string; alias: string }> = [];
  for (const from of seen.visible) {
    if (from === node || !requirable(from)) continue;
    for (const [pAlias, ref] of Object.entries(manifests[from]?.provides ?? {})) {
      const decl = IFACES.ifaces[ref];
      if (decl === undefined) continue;
      if (satisfies(decl, required, IFACES).length === 0) {
        matches.push({ module: from, alias: pAlias });
      }
    }
  }
  if (matches.length !== 1) {
    throw new Error(
      `${node}: requirement '${alias}' (${req.iface}) resolves to ${matches.length} modules (${matches.map((m) => m.module).join(", ")}) — the boot would refuse it`,
    );
  }
  return matches[0]!;
}

/** Group → groups it depends on: every requirement of its own node and its descendants, resolved to the owner group of the providing child. */
function groupEdges(): Map<string, Set<string>> {
  const edges = new Map<string, Set<string>>(GROUPS.map((g) => [g, new Set<string>()]));
  const membersOf = new Map<string, string[]>(GROUPS.map((g) => [g, []]));
  for (const name of Object.keys(manifests)) {
    const owner = ownerOf(name);
    if (owner !== null && owner !== name) membersOf.get(owner)?.push(name);
  }
  for (const group of GROUPS) {
    for (const node of [group, ...(membersOf.get(group) ?? [])]) {
      const m = manifests[node];
      if (m === undefined) continue;
      for (const [alias, req] of Object.entries(m.requires ?? {})) {
        const resolved = resolveRequirement(node, alias, req);
        const provider = resolveExport(resolved.module, resolved.alias);
        const owner = ownerOf(provider);
        if (owner !== null && owner !== group) edges.get(group)!.add(owner);
      }
    }
  }
  return edges;
}

/** Tarjan's strongly connected components, over the group edges. */
function sccsOver(edges: Map<string, Set<string>>): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Map<string, boolean>();
  const stack: string[] = [];
  const out: string[][] = [];
  const strong = (v: string): void => {
    index.set(v, counter);
    low.set(v, counter);
    counter += 1;
    stack.push(v);
    onStack.set(v, true);
    for (const w of edges.get(v) ?? []) {
      if (!edges.has(w)) continue;
      if (!index.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.get(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      const component: string[] = [];
      for (;;) {
        const w = stack.pop()!;
        onStack.set(w, false);
        component.push(w);
        if (w === v) break;
      }
      out.push(component);
    }
  };
  for (const v of [...edges.keys()].sort()) {
    if (!index.has(v)) strong(v);
  }
  return out;
}

/** Every resolved edge whose source and target sit in one SCC: one `A -> B` line per edge. */
function cyclicEdges(edges: Map<string, Set<string>>): Set<string> {
  const sccOf = new Map<string, number>();
  sccsOver(edges).forEach((component, at) => {
    for (const member of component) sccOf.set(member, at);
  });
  const out = new Set<string>();
  for (const [from, tos] of edges) {
    for (const to of tos) {
      const at = sccOf.get(from);
      if (at !== undefined && at === sccOf.get(to)) out.add(`${from} -> ${to}`);
    }
  }
  return out;
}

/** The baseline's cyclic edges, one `A -> B` line per resolved directed edge. */
function baselineEdges(): Set<string> {
  return readFileSync(BASELINE, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.trim().startsWith("//"))
    .reduce((set, line) => set.add(line.trim()), new Set<string>());
}

describe("the DI graph's cycles", () => {
  it("the platform root's groups all carry manifests", () => {
    expect(GROUPS.length).toBeGreaterThan(0);
    for (const group of GROUPS) {
      expect(manifests[group], `group ${group} has no manifest`).toBeDefined();
    }
  });

  it("holds the DI cycle count to the baseline", () => {
    if (!existsSync(GENERATED)) {
      throw new Error(
        "src/ifaces.json is missing: run `pnpm gen:ifaces` (test and typecheck regenerate it)",
      );
    }
    const edges = cyclicEdges(groupEdges());
    const baseline = baselineEdges();
    const added = [...edges].filter((edge) => !baseline.has(edge)).sort();
    const stale = [...baseline].filter((edge) => !edges.has(edge)).sort();
    expect(
      added,
      `new cyclic DI edges (fix them; the baseline only shrinks — see di-scc.baseline.txt): ${added.join(" | ")}`,
    ).toEqual([]);
    expect(
      stale,
      `baseline lines whose edge is no longer cyclic — delete them: ${stale.join(" | ")}`,
    ).toEqual([]);
  });

  it("the platform tree itself still passes the kernel's check", () => {
    // The ratchet reads the generated table; the kernel's own cycle rejection runs where
    // the tree boots. This asserts the table still describes the declared tree, so a
    // drifted generator cannot make the ratchet measure a phantom graph.
    const def = moduleDefOf(PlatformModule, { manifests: manifestTable });
    expect(def.manifest.name).toBe(ROOT);
  });
});
