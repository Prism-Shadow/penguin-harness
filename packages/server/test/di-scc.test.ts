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
 * Every requirement is resolved by the kernel's own resolution, not a re-derivation of it:
 * `resolvedWiring` (kernel/module.ts) runs the boot's check and wiring over the declared
 * tree — the same code paths `bootModules` runs, with no module code executed — and returns,
 * per module, the providing child each requirement wires to through the exports. A tree the
 * boot would refuse throws there, and a table drifted from the classes throws in
 * moduleDefOf: a broken tree is a failed test, not a skipped edge. This test adds only the
 * folding to groups and the cycle count.
 *
 * The graph is read off the generated interface table (src/ifaces.json, which `pnpm test`
 * and `pnpm typecheck` regenerate before the suite runs): one node per child of the
 * platform root (a group), one edge per requirement any node of the group declares, folded
 * to the group that owns the providing child. The parent edges (a group's children) are
 * folded into ownership and never join two groups.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { moduleDefOf, resolvedWiring } from "@prismshadow/penguin-core/kernel";
import type {
  IfaceDecl,
  IfaceTable,
  ManifestTable,
  ModuleDef,
  TypeTable,
} from "@prismshadow/penguin-core/kernel";
import { defaultAppPluginsDir } from "../src/app.js";
import { loadAppPluginHost, readAppPluginNames } from "../src/hmr/platform.js";
import { PlatformModule } from "../src/platform.js";
import table from "../src/ifaces.json" with { type: "json" };

const BASELINE = fileURLToPath(new URL("./di-scc.baseline.txt", import.meta.url));
const GENERATED = fileURLToPath(new URL("../src/ifaces.json", import.meta.url));

/** The generated table, as this test reads it: manifests, interface declarations, types. */
const generated = table as unknown as {
  modules: ManifestTable;
  ifaces: Record<string, IfaceDecl>;
  types: TypeTable;
};
const manifestTable = generated.modules;
// Assemble the real application root exactly as server boot does (`app.ts` -> `hmr/platform.ts`):
// static `PlatformModule` plus the required built-in app-root plugins (`@prismshadow/penguin-library-setting`, etc.).
const appPluginsDir = defaultAppPluginsDir();
const appPluginNames = readAppPluginNames(appPluginsDir);
const appHost = await loadAppPluginHost(appPluginsDir, appPluginNames);
const actualRoot = moduleDefOf(PlatformModule, {
  manifests: manifestTable,
  extra: [...appHost.modules()],
});
/** The assembled interface declarations, including dynamically loaded app-root plugins. */
const IFACES: IfaceTable = appHost.ifaces({
  ifaces: generated.ifaces ?? {},
  types: generated.types ?? {},
});

const ROOT = actualRoot.manifest.name;
/** The platform root's children: the groups this test counts. */
const GROUPS = (actualRoot.children ?? []).map((child) => child.manifest.name);
/** Module name → owning group directly from the assembled tree (`null` for the root itself). */
const ownerByNode = new Map<string, string | null>([[ROOT, null]]);
function indexGroup(node: ModuleDef, owner: string): void {
  const name = node.manifest.name;
  if (ownerByNode.has(name)) {
    throw new Error(`duplicate module in assembled platform tree: ${name}`);
  }
  ownerByNode.set(name, owner);
  for (const child of node.children ?? []) indexGroup(child, owner);
}
for (const group of actualRoot.children ?? []) indexGroup(group, group.manifest.name);

/** Group → groups it depends on: every requirement of each of its nodes, resolved to the owner group of the providing child — the wiring the kernel itself computes. */
function groupEdges(): Map<string, Set<string>> {
  const wiring = resolvedWiring(actualRoot, {
    ifaces: IFACES,
  });
  const edges = new Map<string, Set<string>>(GROUPS.map((g) => [g, new Set<string>()]));
  for (const [node, requirements] of Object.entries(wiring)) {
    const group = ownerByNode.get(node);
    if (group === undefined) {
      throw new Error(`wired module has no owning group in assembled platform tree: ${node}`);
    }
    if (group === null) continue;
    const own = edges.get(group)!;
    for (const w of Object.values(requirements)) {
      const owner = ownerByNode.get(w.from);
      if (owner === undefined) {
        throw new Error(`wired provider has no owning group in assembled platform tree: ${w.from}`);
      }
      if (owner !== null && owner !== group) own.add(owner);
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
  it("the platform root's groups (including required app-root plugins) all carry manifests", () => {
    expect(appPluginNames).toContain("@prismshadow/penguin-library-setting");
    expect(GROUPS).toContain("SettingsModule");
    expect(GROUPS.length).toBeGreaterThan(0);
    for (const group of GROUPS) {
      expect(ownerByNode.get(group), `group ${group} has no manifest`).toBe(group);
    }
  });

  it("holds the DI cycle count to the baseline", () => {
    if (!existsSync(GENERATED)) {
      throw new Error(
        "src/ifaces.json is missing: run `pnpm gen:ifaces` (test and typecheck regenerate it)",
      );
    }
    // moduleDefOf checked the classes against the table, and resolvedWiring ran the boot's
    // own check over the tree — either throws on a drifted table or a refused tree, before
    // an edge is counted.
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
});
