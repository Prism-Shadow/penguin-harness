/**
 * Four trees and the wires from the capabilities to their entries. An entry's place and order come
 * from the map's nodes; what hangs from what comes from the code: a command's own words, a path's
 * folders, a plugin's Skills.
 */
import type { FoundPlace } from "./extract/found";
import type { MapNode, Tree, TreeEntry, Wire } from "./types";

export interface TreeResult {
  trees: Tree[];
  wires: Wire[];
  errors: string[];
}

/** More features than this, and an entry is not made for any of them. */
const MAX_FEATURES = 5;

const entryOf = (node: MapNode, name: string): TreeEntry => ({
  id: node.id,
  name,
  ...(node.base && { base: true }),
});

const argumentOf = (node: MapNode) => node.source!.slice(node.source!.indexOf(":") + 1);

/** `config`, with `config model add` typed under it, holds `model`, which holds `add`. */
function commandEntry(node: MapNode, commands: readonly string[]): TreeEntry {
  const word = argumentOf(node);
  const root = entryOf(node, word);
  for (const command of commands) {
    const words = command.split(" ");
    if (words[0] !== word) continue;
    let at = root;
    for (const next of words.slice(1)) {
      let child = at.children?.find((entry) => entry.name === next);
      if (child === undefined) {
        child = { id: `${at.id}/${next}`, name: next };
        (at.children ??= []).push(child);
      }
      at = child;
    }
  }
  return root;
}

/** Hangs each path from the longest other path it lies in, and names it by what is left. */
function fileEntries(nodes: readonly MapNode[]): TreeEntry[] {
  const entries = new Map(nodes.map((node) => [argumentOf(node), entryOf(node, node.title.en)]));
  const top: TreeEntry[] = [];
  for (const [file, entry] of entries) {
    const folders = file.split("/");
    let depth = folders.length - 1;
    while (depth > 0 && !entries.has(folders.slice(0, depth).join("/"))) depth--;
    const holder = entries.get(folders.slice(0, depth).join("/"));
    entry.name = folders.slice(depth).join("/") + (entry.name.endsWith("/") ? "/" : "");
    if (holder === undefined) top.push(entry);
    else (holder.children ??= []).push(entry);
  }
  return top;
}

export function* walk(entries: readonly TreeEntry[]): Generator<TreeEntry> {
  for (const entry of entries) {
    yield entry;
    yield* walk(entry.children ?? []);
  }
}

export function buildTrees(
  nodes: readonly MapNode[],
  found: ReadonlyMap<string, FoundPlace>,
  written: ReadonlyMap<string, readonly string[]>,
  commands: readonly string[],
): TreeResult {
  const errors: string[] = [];
  const of = (kind: string) => nodes.filter((node) => node.source?.startsWith(`${kind}:`));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  /** A folder of code, shown by the place that groups what is in it. */
  const holding = (name: string, inside: readonly MapNode[]): TreeEntry[] => {
    const group = byId.get(inside[0]?.parent ?? "");
    if (group === undefined) return [];
    const children = inside.map((node) => entryOf(node, `${argumentOf(node)}/`));
    return [{ ...entryOf(group, name), children }];
  };
  const skillsIn = (id: string) =>
    nodes
      .filter((node) => node.kind === "skill" && node.parent === id)
      .map((node) => entryOf(node, node.title.en));

  const folders = of("folder").map((node): TreeEntry => {
    const skills = skillsIn(node.id);
    const inside = skills.length > 0 ? "/skills" : "";
    return {
      ...entryOf(node, `${argumentOf(node)}${inside}/`),
      ...(skills.length > 0 && { children: skills }),
    };
  });
  const plugins = of("plugin");
  const cli = of("command").map((node) => commandEntry(node, commands));
  const data = fileEntries(of("file"));
  // A plugin with one Skill is that Skill: one line for both.
  const skills = plugins.map((node): TreeEntry => {
    const children = skillsIn(node.id);
    return {
      ...entryOf(node, `${argumentOf(node)}/`),
      ...(children.length > 1 && { children }),
    };
  });
  const ownPlugins = plugins.filter((node) => found.get(node.source ?? "")?.workspace);
  const pluginGroup = byId.get(ownPlugins[0]?.parent ?? "");
  const repo: TreeEntry[] = [
    ...holding("packages/", of("package")),
    ...holding("library/", of("library")),
    // The Skill tree lists them one by one.
    ...(pluginGroup === undefined
      ? []
      : [{ ...entryOf(pluginGroup, "plugins/"), base: true as const }]),
    ...folders,
  ];

  const all = new Map(
    [...walk([...cli, ...repo, ...data, ...skills])].map((entry) => [entry.id, entry]),
  );
  /** A plugin's only Skill is on the plugin's line. */
  const entryAt = (node: MapNode, below = ""): string | undefined =>
    [node.id + below, ...(node.kind === "skill" ? [node.parent!] : [])].find((id) => all.has(id));
  const idOf = (source: string): string | undefined => {
    const typed = /^command:(\S+) (.+)$/.exec(source);
    const [key, rest] = typed
      ? [`command:${typed[1]}`, `/${typed[2]!.replaceAll(" ", "/")}`]
      : [source, ""];
    const node = nodes.find((item) => item.source === key || (!item.source && item.id === key));
    return node && entryAt(node, rest);
  };

  const features = new Map<string, Set<string>>();
  const wire = (feature: string, entry: string) => {
    if (all.get(entry)?.base) return;
    features.set(entry, (features.get(entry) ?? new Set()).add(feature));
  };
  const capabilityOf = (node: MapNode): MapNode | undefined =>
    node.kind === "capability"
      ? node
      : node.kind === "part" && node.parent !== null
        ? capabilityOf(byId.get(node.parent)!)
        : undefined;
  const places = [...found.values()];
  const nodeOf = new Map(nodes.flatMap((node) => (node.source ? [[node.source, node]] : [])));
  // What a capability itself names comes first; its parts speak only for entries it leaves open.
  const threads = nodes
    .filter((node) => node.status !== "planned" && capabilityOf(node) !== undefined)
    .sort((a, b) => Number(a.kind === "part") - Number(b.kind === "part"));
  const byItself = new Set<string>();
  for (const node of threads) {
    const feature = capabilityOf(node)!;
    for (const source of written.get(node.id) ?? []) {
      const entry = idOf(source);
      if (entry === undefined) errors.push(`${node.id}: ${source} is in none of the trees`);
      else if (all.get(entry)!.base)
        errors.push(`${node.id}: ${source} is marked as shared by all, so it takes no wire`);
      else {
        byItself.add(entry);
        wire(feature.id, entry);
      }
    }
    for (const { path: file, symbol } of node.code ?? [])
      for (const place of places) {
        const [kind] = place.source.split(":", 1);
        const made =
          kind === "command"
            ? file === place.file
            : kind === "file"
              ? symbol !== undefined &&
                place.code.some((c) => c.path === file && c.symbol === symbol)
              : kind === "skill"
                ? file.startsWith(place.code[0]!.path.replace(/SKILL\.md$/, ""))
                : place.workspace !== undefined && `${file}/`.startsWith(`${place.workspace.dir}/`);
        const at = made ? nodeOf.get(place.source) : undefined;
        const entry = at && entryAt(at);
        if (entry === undefined) continue;
        if (node.kind === "capability") byItself.add(entry);
        else if (byItself.has(entry)) continue;
        wire(feature.id, entry);
      }
  }

  // Once on a branch: what is wired higher up holds for what lies below.
  const wires: Wire[] = [];
  const settle = (entry: TreeEntry, above: ReadonlySet<string>): void => {
    const own = [...(features.get(entry.id) ?? [])].filter((feature) => !above.has(feature));
    if (own.length > MAX_FEATURES)
      errors.push(
        `${entry.id}: ${own.length} capabilities name it. Mark it \`base\`, or leave out those it is not made for.`,
      );
    wires.push(...own.map((feature) => ({ feature, entry: entry.id })));
    for (const child of entry.children ?? []) settle(child, new Set([...above, ...own]));
  };
  const trees: Tree[] = [
    { id: "cli", entries: cli },
    { id: "repo", entries: repo },
    { id: "data", entries: data },
    { id: "skills", entries: skills },
  ];
  for (const tree of trees) for (const entry of tree.entries) settle(entry, new Set());
  return { trees, wires, errors };
}
