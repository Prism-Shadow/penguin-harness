/**
 * The page's four trees and the wires from the capabilities to their entries. An entry's place and
 * order come from the map's nodes; what hangs from what comes from the code: a command's own words,
 * a path's folders, a plugin's Skills.
 */
import type { FoundPlace } from "./extract/found";
import type { Budget, MapNode, Text, Tree, TreeEntry, Wire } from "./types";

type Budgets = readonly (Budget & { value: number })[];

export interface TreeResult {
  trees: Tree[];
  wires: Wire[];
  errors: string[];
}

/** More features than this, and an entry is not made for any of them. */
const MAX_FEATURES = 5;

export const noteOf = (node: MapNode): Text =>
  node.note ?? { zh: node.line.zh.replace(/。$/, ""), en: node.line.en.replace(/\.$/, "") };

const entryOf = (node: MapNode, name: string): TreeEntry => ({
  id: node.id,
  name,
  note: noteOf(node),
  ...(node.size !== undefined && { size: node.size }),
  ...(node.base && { base: true }),
});

const argumentOf = (node: MapNode) => node.source!.slice(node.source!.indexOf(":") + 1);

const leaves = (entry: TreeEntry): number =>
  entry.children?.reduce((all, child) => all + leaves(child), 0) ?? 1;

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
        child = { id: `${at.id}/${next}`, name: next, place: node.id };
        (at.children ??= []).push(child);
      }
      at = child;
    }
  }
  if (root.children !== undefined) root.size = leaves(root);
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
  budgets: Budgets,
): TreeResult {
  const errors: string[] = [];
  const of = (kind: string) => nodes.filter((node) => node.source?.startsWith(`${kind}:`));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const budget = (key: Budget["key"]) => budgets.find((item) => item.key === key)!;
  /** A folder of code, shown by the place that groups what is in it. */
  const holding = (name: string, inside: readonly MapNode[], key: Budget["key"]): TreeEntry[] => {
    const { value, limit } = budget(key);
    const group = byId.get(inside[0]?.parent ?? "");
    if (group === undefined) return [];
    const children = inside.map((node) => entryOf(node, `${argumentOf(node)}/`));
    return [{ ...entryOf(group, name), children, count: value, limit }];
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
      ...(skills.length > 0 && { children: skills, count: skills.length }),
    };
  });
  const plugins = of("plugin");
  const cli = of("command").map((node) => commandEntry(node, commands));
  const data = fileEntries(of("file"));
  // A plugin with one Skill is that Skill: one line for both.
  const skills = plugins.map((node): TreeEntry => {
    const { size, ...entry } = entryOf(node, `${argumentOf(node)}/`);
    const children = skillsIn(node.id);
    const files = found.get(node.source ?? "")?.workspace?.files ?? 0;
    return {
      ...entry,
      // One source file is the plugin's list of contents, not code.
      ...(files > 1 && size !== undefined && { size }),
      ...(children.length > 1 && { children }),
    };
  });
  const ownPlugins = plugins.filter((node) => found.get(node.source ?? "")?.workspace);
  const pluginGroup = byId.get(ownPlugins[0]?.parent ?? "");
  const repo: TreeEntry[] = [
    ...holding("packages/", of("package"), "packages"),
    ...holding("library/", of("library"), "libraries"),
    // The Skill tree lists them one by one.
    ...(pluginGroup === undefined
      ? []
      : [
          {
            ...entryOf(pluginGroup, "plugins/"),
            size: ownPlugins.reduce((all, node) => all + (node.size ?? 0), 0),
            count: ownPlugins.length,
            base: true as const,
          },
        ]),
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
  const unserved = new Set<string>();
  const wires: Wire[] = [];
  const settle = (entry: TreeEntry, above: ReadonlySet<string>, covered: boolean): boolean => {
    const own = [...(features.get(entry.id) ?? [])].filter((feature) => !above.has(feature));
    const here = new Set([...above, ...own]);
    if (own.length > MAX_FEATURES)
      errors.push(
        `${entry.id}: ${own.length} capabilities name it. Mark it \`base\`, or leave out those it is not made for.`,
      );
    wires.push(...own.map((feature) => ({ feature, entry: entry.id })));
    const held = covered || entry.base === true || own.length > 0;
    const below = (entry.children ?? []).map((child) => settle(child, here, held));
    const serves = held || below.some(Boolean);
    if (!serves) {
      for (const child of entry.children ?? []) unserved.delete(child.id);
      unserved.add(entry.id);
    }
    return serves;
  };
  const tree = (
    id: Tree["id"],
    root: string,
    entries: TreeEntry[],
    count: number,
    limit?: number,
  ): Tree => {
    unserved.clear();
    for (const entry of entries) settle(entry, new Set(), false);
    return {
      id,
      root,
      entries,
      count,
      ...(limit !== undefined && { limit }),
      unserved: [...unserved],
    };
  };
  const [ofCommands, ofLibraries, ofPackages, ofSkills] = (
    ["commands", "libraries", "packages", "skills"] as const
  ).map(budget);
  const trees = [
    tree("cli", "penguin", cli, ofCommands!.value, ofCommands!.limit),
    tree(
      "repo",
      "penguin-harness/",
      repo,
      ofLibraries!.value + ofPackages!.value,
      ofLibraries!.limit + ofPackages!.limit,
    ),
    tree("data", "~/.penguin/data/", data, [...walk(data)].length),
    tree("skills", "Skill", skills, ofSkills!.value, ofSkills!.limit),
  ];
  return { trees, wires, errors };
}
