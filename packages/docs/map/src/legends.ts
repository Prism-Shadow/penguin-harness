/**
 * The four trees below the diagram, each with one number, and what each component lights in them.
 * An entry has the id of the place that explains it, so the wires of `trees.ts` hold here too.
 */
import type { DataSnapshot } from "./extract/data-folder";
import { held, owningPath } from "./footprints";
import type { PromptPart } from "./system-prompt";
import { ENCODING } from "./tokens";
import type {
  Atlas,
  Footprint,
  Legend,
  LegendEntry,
  LegendId,
  MapNode,
  Reach,
  SkillSize,
  Tree,
  TreeEntry,
  Wire,
} from "./types";

/** Folders whose contents are listed one level down. */
const OPENED = ["library", "packages", "plugins"];
/** The files of the repository's root, as one entry: `./`. */
const ROOT = ".";

export interface LegendSources {
  nodes: readonly MapNode[];
  trees: readonly Tree[];
  wires: readonly Wire[];
  footprints: Readonly<Record<string, Footprint>>;
  /** The disk space of a new installation. */
  data: DataSnapshot;
  /** The repository's source files with their lines. */
  source: ReadonlyMap<string, number>;
  /** A command's words -> the tokens its own help prints. */
  help: Readonly<Record<string, number>>;
  /** By a Skill's place. */
  skills: ReadonlyMap<string, SkillSize>;
  /** The default Agent's system prompt, which it reads in every request. */
  prompt: readonly PromptPart[];
}

const sum = (entries: readonly Pick<LegendEntry, "size">[]) =>
  entries.reduce((all, { size }) => all + size, 0);

const bySize = (entries: readonly LegendEntry[]): LegendEntry[] =>
  [...entries].sort((a, b) => b.size - a.size);
/** The largest first, and nothing of size 0. */
const ordered = (entries: readonly LegendEntry[]): LegendEntry[] =>
  bySize(entries.filter(({ size }) => size > 0));

const idsIn = (entries: readonly LegendEntry[]): string[] =>
  entries.flatMap(({ id, children = [] }) => [id, ...idsIn(children)]);

const legend = (id: LegendId, entries: readonly LegendEntry[]): Legend => ({
  id,
  total: sum(entries),
  entries: ordered(entries),
});

/** An entry with children counts what it has itself and all of them. */
const holding = (id: string, name: string, own: number, inside: LegendEntry[]): LegendEntry => {
  const children = ordered(inside);
  return { id, name, size: own + sum(children), ...(children.length > 0 && { children }) };
};

export function buildLegends(from: LegendSources): {
  legends: Legend[];
  reach: Record<string, Reach>;
  omissions: string[];
} {
  const { nodes, wires, footprints, data, source, help } = from;
  const omissions: string[] = [];
  const treeOf = (id: Tree["id"]) => from.trees.find((tree) => tree.id === id)?.entries ?? [];
  const bySource = new Map(nodes.flatMap(({ id, source }) => (source ? [[source, id]] : [])));

  // Where each file is: the root, a folder of it, or a folder one level down in an opened one.
  const placeOf = (file: string): string => {
    const [top = "", below, ...rest] = file.split("/");
    if (below === undefined) return ROOT;
    return OPENED.includes(top) && rest.length > 0 ? `${top}/${below}` : top;
  };
  const folders = new Map<string, number>();
  for (const [file, lines] of source)
    folders.set(placeOf(file), (folders.get(placeOf(file)) ?? 0) + lines);
  const kinds: Record<string, string> = {
    library: "library",
    packages: "package",
    plugins: "plugin",
  };
  const folderId = (folder: string): string => {
    const [top = "", below] = folder.split("/");
    const place = below
      ? bySource.get(`${kinds[top]}:${below}`)
      : (bySource.get(`folder:${top}`) ??
        treeOf("repo").find(({ name }) => name === `${top}/`)?.id);
    return place ?? `files/${folder === ROOT ? "root" : folder}`;
  };
  const files = [...new Set([...folders.keys()].map((folder) => folder.split("/")[0]!))].map(
    (top) =>
      holding(
        folderId(top),
        `${top}/`,
        folders.get(top) ?? 0,
        [...folders]
          .filter(([folder]) => folder.startsWith(`${top}/`))
          .map(([folder, size]) => ({
            id: folderId(folder),
            name: `${folder.slice(top.length + 1)}/`,
            size,
          })),
      ),
  );

  const typed = new Set<string>();
  const command =
    (above: string) =>
    ({ id, name, children = [] }: Tree["entries"][number]): LegendEntry => {
      const words = above + name;
      typed.add(words);
      return holding(id, name, help[words] ?? 0, children.map(command(`${words} `)));
    };
  const cli = treeOf("cli").map(command(""));
  const gone = [...typed].filter((words) => help[words] === undefined);
  const unknown = typed.size > 0 ? Object.keys(help).filter((words) => !typed.has(words)) : [];
  for (const words of [...gone, ...unknown])
    omissions.push(
      `\`penguin ${words}\` is ${gone.includes(words) ? "not in packages/docs/map/cli-help.json" : "only in packages/docs/map/cli-help.json"}. Run \`pnpm --filter @prismshadow/penguin-cli test help-size -u\`.`,
    );

  const skillsBelow = (parent: string): MapNode[] =>
    nodes.filter((node) => node.kind === "skill" && node.parent === parent);
  const used = (skill: MapNode) => from.skills.get(skill.id)?.used ?? 0;
  const skillEntry = (id: string, name: string): LegendEntry => {
    const inside = skillsBelow(id);
    // A plugin with one Skill is that Skill, as in the trees the wires are for.
    if (inside.length === 1) return { id, name, size: used(inside[0]!) };
    return holding(
      id,
      name,
      0,
      inside.map((skill) => ({ id: skill.id, name: skill.title.en, size: used(skill) })),
    );
  };
  const agents = bySource.get("folder:.agents");
  const skills = [
    ...treeOf("skills").map(({ id, name }) => skillEntry(id, name.replace(/\/$/, ""))),
    ...(agents === undefined ? [] : [skillEntry(agents, ".agents")]),
    {
      ...holding(
        "prompt",
        "system_prompt",
        0,
        from.prompt.map(({ id, title, size, children = [] }) => ({
          ...holding(id, title.en, size - sum(children), children),
          title,
        })),
      ),
      title: { zh: "默认系统提示词", en: "Default system prompt" },
    },
  ];

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const pathOf = (id: string) => byId.get(id)?.source?.slice("file:".length) ?? "";
  /** What the server keeps for itself, at weight 3, is left to the drawer. */
  const kept = (entries: readonly TreeEntry[]) =>
    entries.filter(({ id }) => (byId.get(id)?.weight ?? 1) < 3);
  const dataEntry = ({ id, name, children = [] }: TreeEntry): LegendEntry => {
    const inside = bySize(kept(children).map(dataEntry));
    const size = (data.bytes[pathOf(id)] ?? 0) + sum(inside);
    return { id, name, size, ...(inside.length > 0 && { children: inside }) };
  };
  const disk = bySize(kept(treeOf("data")).map(dataEntry));

  const legends: Legend[] = [
    legend("files", files),
    { id: "data", total: sum(disk), entries: disk, measured: data.measured },
    { ...legend("cli", cli), encoding: ENCODING },
    { ...legend("skills", skills), encoding: ENCODING },
  ];

  const wired = new Map<string, string[]>();
  for (const { feature, entry } of wires) wired.set(entry, [...(wired.get(entry) ?? []), feature]);
  const commands = [...held(treeOf("cli"), wired)];
  const listed = [...held(treeOf("skills"), wired)];
  const stored = [...held(treeOf("data"), wired)];
  const owners = new Map(
    Object.entries(footprints).flatMap(([id, { code }]) => code.map(({ path }) => [path, id])),
  );
  const owned = [...source.keys()].flatMap((file) => {
    const by = owners.get(owningPath(file, owners) ?? "");
    return by === undefined ? [] : [{ by, entry: folderId(placeOf(file)) }];
  });
  const shown = new Map(legends.map(({ id, entries }) => [id, idsIn(entries)]));
  const lit = (id: LegendId, size: number, entries: readonly string[]) => {
    const wanted = new Set(entries);
    return { size, entries: shown.get(id)!.filter((entry) => wanted.has(entry)) };
  };

  const reachOf = ([id, footprint]: [string, Footprint]): [string, Reach] => {
    const files = owned.filter(({ by }) => by === id);
    const typedFor = commands.filter(({ features }) => features.includes(id));
    const storedFor = stored.filter(({ features }) => features.includes(id));
    const readFor = listed.filter(({ features }) => features.includes(id));
    const told = from.prompt.filter(({ capability }) => capability === id);
    return [
      id,
      {
        files: lit(
          "files",
          footprint.lines,
          files.map(({ entry }) => entry),
        ),
        data: lit(
          "data",
          storedFor.reduce((all, { entry }) => all + (data.bytes[pathOf(entry.id)] ?? 0), 0),
          storedFor.map(({ entry }) => entry.id),
        ),
        cli: lit(
          "cli",
          typedFor.reduce((all, { names }) => all + (help[names.join(" ")] ?? 0), 0),
          typedFor.map(({ entry }) => entry.id),
        ),
        skills: lit(
          "skills",
          footprint.skills.reduce((all, skill) => all + skill.used, 0) + sum(told),
          [
            ...readFor.map(({ entry }) => entry.id),
            ...idsIn(told.map(({ title, ...part }) => ({ ...part, name: title.en }))),
          ],
        ),
      },
    ];
  };
  return {
    legends,
    reach: Object.fromEntries(Object.entries(footprints).map(reachOf)),
    omissions,
  };
}
