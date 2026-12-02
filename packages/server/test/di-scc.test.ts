/**
 * The DI graph's cycles, as a ratchet: the server's module tree (src/platform.ts) is a
 * dependency graph — a group requires what another group exports, resolved through the
 * exports to the child that provides it — and a cycle means the groups on it stand in each
 * other's creation order. The kernel orders the creation by the same graph and would reject
 * a true deadlock, but a cycle is not one: each side reads the others only after all are
 * created, so it boots and then never goes away. This test is where the cycles are counted,
 * so they can only fall: a change that adds one (a new `@Use()` pointing back at a group
 * that already needs this one, on a path home) fails here, and removing one deletes its
 * line in `di-scc.baseline.txt`.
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
import { moduleDefOf } from "@prismshadow/penguin-core/kernel";
import type { IfaceTable, ManifestTable } from "@prismshadow/penguin-core/kernel";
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

/** The generated manifests, as this test reads them. */
const manifestTable = (table as unknown as { modules: ManifestTable }).modules;
const manifests = manifestTable as unknown as Record<string, ManifestRow>;

/** The platform root's children: the groups this test counts. */
const GROUPS = [...(manifests[PlatformModule.name]?.children ?? [])];

/** The group `node` belongs to: its nearest ancestor in the group list (`null` for the root's own providers, which need no group). */
function ownerOf(node: string): string | null {
  let cur: string | null = node;
  while (cur !== null && !GROUPS.includes(cur)) {
    cur = parentOf(cur);
  }
  return cur === "PlatformModule" ? null : cur;
}

function parentOf(node: string): string | null {
  for (const [name, m] of Object.entries(manifests)) {
    if ((m.children ?? []).includes(node)) return name;
  }
  return null;
}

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
        const from = req.from;
        if (from === undefined || manifests[from] === undefined) continue;
        const provider = resolveExport(from, alias);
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

/** The baseline's cycle components, each as its member list, sorted, joined by ` <-> `. */
function baselineComponents(): Set<string> {
  return readFileSync(BASELINE, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.trim().startsWith("//"))
    .map((line) =>
      line
        .split("<->")
        .map((s) => s.trim())
        .sort()
        .join(" <-> "),
    )
    .reduce((set, line) => set.add(line), new Set<string>());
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
    const edges = groupEdges();
    const components = sccsOver(edges)
      .filter((c) => c.length > 1)
      .map((c) => c.slice().sort().join(" <-> "))
      .sort();
    const baseline = baselineComponents();
    const added = components.filter((c) => !baseline.has(c));
    const stale = [...baseline].filter((c) => !components.includes(c)).sort();
    expect(
      added,
      `new DI cycles (fix them; the baseline only shrinks — see di-scc.baseline.txt): ${added.join(" | ")}`,
    ).toEqual([]);
    expect(
      stale,
      `baseline lines whose cycle no longer exists — delete them: ${stale.join(" | ")}`,
    ).toEqual([]);
  });

  it("the platform tree itself still passes the kernel's check", () => {
    // The ratchet reads the generated table; the kernel's own cycle rejection runs where
    // the tree boots. This asserts the table still describes the declared tree, so a
    // drifted generator cannot make the ratchet measure a phantom graph.
    const def = moduleDefOf(PlatformModule, { manifests: manifestTable });
    expect(def.manifest.name).toBe("PlatformModule");
  });
});
