/** The data of the page: what an Agent wrote of the project, with what was measured. */
import type { Legend, LegendId, Reach, ShippedPlugin, Text } from "../../../docs/map/src/types";
import type { IconName } from "../../../ui/src/components/icons/icons";
import type { Row } from "../../src/lib/map/folded";
import type { CanvasNode, CanvasSource, PartsSource } from "../../src/lib/map/source";
import { ENCODING } from "../../../docs/map/src/tokens";
import { isIn, modulesOf, ownerOf, plain, READERS } from "./input";
import type { Language, MapInput, Owned, Place, Words } from "./input";
import { typed } from "./measure";
import type { Measured } from "./measure";
import { sizedTree, withRest } from "./tree";

/** What the page says of the project, by language. */
export interface ProjectWords {
  title: string;
  lead: string;
  core: { title: string; loop: string[] };
  /** On the line between a layer and the core. */
  links: Record<string, string>;
  plugins: { title: string; from: string; groups: Record<string, string> };
  /** When the data folder was measured: "after one run". */
  data: string;
}

export interface PageData {
  project: { name: string; url: string | null };
  languages: Language[];
  words: Record<Language, ProjectWords>;
  measured: { commit: string | null; date: string; files: number };
  canvas: CanvasSource;
  parts: PartsSource;
}

/** The places of the layers on the board, by the names the components have for them. */
const LAYER: Record<Place, string> = {
  left: "talk",
  top: "extensions",
  inside: "builtin",
  bottom: "manage",
  right: "tools",
};
const CORE = "engine/core";

export const text = (words: Words | undefined): Text =>
  typeof words === "object" ? words : { zh: words ?? "", en: words ?? "" };

const moduleId = (id: string) => `capabilities/${id}`;
const repositoryId = (name: string) => `repositories/${name}`;

const sum = (sizes: readonly number[]) => sizes.reduce((all, size) => all + size, 0);

/** Where a path or an address leads, seen from the page: `path/to/file.ts#L12`, `docs/x.md#part`. */
export function hrefOf(place: string, url: string | null): string {
  if (/^https?:/.test(place)) return place;
  const [file = "", section] = place.split("#");
  const at = `${encodeURI(plain(file))}${section === undefined ? "" : `#${encodeURI(section)}`}`;
  return url !== null && /^https:\/\/(?:github|gitlab)\.com\//.test(url)
    ? `${url.replace(/(?:\.git)?\/*$/, "")}/blob/HEAD/${at}`
    : `../${at}`;
}

/** The commands as a tree: a subcommand in its command, and a CLI beside others in one of its own. */
function commandTree(input: MapInput, tokens: ReadonlyMap<string, number>) {
  const clis = input.cli ?? [];
  const idOf = (command: string) => `cli/${command}`;
  const inside = (above: string): string[] =>
    [...tokens.keys()].filter((command) => {
      if (!command.startsWith(`${above} `)) return false;
      const holder = [...tokens.keys()].filter(
        (other) => other !== command && command.startsWith(`${other} `),
      );
      return holder.sort((a, b) => b.length - a.length)[0] === above;
    });
  const row = (command: string, above: string): Row => {
    const children = inside(command).map((one) => row(one, command));
    const size = tokens.get(command)! + sum(children.map((child) => child.size));
    return {
      id: idOf(command),
      name: command.slice(above.length).trim(),
      size,
      ...(children.length > 0 && { children: children.sort((a, b) => b.size - a.size) }),
    };
  };
  const known = clis.filter(({ name }) => tokens.has(name));
  const entries = known.flatMap(({ name }): Row[] => {
    const own = row(name, "");
    if (known.length > 1) return [own];
    return [{ id: idOf(name), name, size: tokens.get(name)! }, ...(own.children ?? [])];
  });
  return { entries: entries.sort((a, b) => b.size - a.size), idOf };
}

/** The Skills, and in one entry what an Agent reads every time. */
function textTree(input: MapInput, { texts, descriptions }: Measured) {
  const skills = new Set((input.skills ?? []).map(plain));
  const idOf = (file: string) => `skills/${file}`;
  const always: Row[] = [...texts]
    .filter(([file]) => !skills.has(file))
    .map(([file, size]) => ({ id: idOf(file), name: file, size }));
  if (descriptions > 0)
    always.push({
      id: "skills/descriptions",
      name: "descriptions",
      title: { zh: "Skill 名称与描述", en: "Names and descriptions of Skills" },
      size: descriptions,
    });
  const entries: Row[] = [...texts]
    .filter(([file]) => skills.has(file))
    .map(([file, size]) => ({ id: idOf(file), name: file.split("/").at(-2) ?? file, size }));
  if (always.length > 0)
    entries.push({
      id: "skills/always",
      name: "always",
      title: { zh: "每次必读", en: "Always read" },
      size: sum(always.map(({ size }) => size)),
      children: always.sort((a, b) => b.size - a.size),
    });
  return { entries: entries.sort((a, b) => b.size - a.size), idOf };
}

/** An entry in every folder that holds half of a tree, so that these folders are open at first. */
function mostOf(entries: readonly Row[], total: number): string[] {
  const [largest] = entries.filter(({ size, children }) => children && size >= total / 2);
  const [first] = largest?.children ?? [];
  return first ? [first.id, ...mostOf(largest!.children!, total)] : [];
}

export function pageOf(input: MapInput, measured: Measured): PageData {
  const { project, core } = input;
  const files = sizedTree("files", measured.lines);
  const data = sizedTree("data", measured.data?.bytes ?? new Map());
  const cli = commandTree(input, measured.commands);
  const skills = textTree(input, measured);
  const legend = (id: LegendId, entries: Row[]): Legend => ({
    id,
    total: sum(entries.map(({ size }) => size)),
    entries,
    ...((id === "cli" || id === "skills") && { encoding: ENCODING }),
  });
  const legends = [
    legend("files", files.entries),
    legend("data", withRest(data.entries, data.total, "data")),
    legend("cli", cli.entries),
    legend("skills", skills.entries),
  ].filter(({ entries }) => entries.length > 0);

  // Whose each file is: the longest path wins, over all modules and the core.
  const modules = modulesOf(input);
  const owners = (pathsOf: (owned: Owned) => readonly string[] | undefined) =>
    new Map([
      ...(pathsOf(core) ?? []).map((path) => [plain(path), CORE] as const),
      ...modules.flatMap(({ module }) =>
        (pathsOf(module) ?? []).map((path) => [plain(path), moduleId(module.id)] as const),
      ),
    ]);
  const ownedCode = owners(({ code }) => code);
  const ownedData = owners(({ data }) => data);
  const names = (input.cli ?? []).map(({ name }) => name);
  /** A command of the map, or the same with the name of its CLI before it. */
  const commandOf = (command: string): string =>
    names.map((name) => typed(name, command)).find((one) => measured.commands.has(one)) ?? command;
  const ownedCommands = new Map([
    ...(core.commands ?? []).map((one) => [commandOf(one), CORE] as const),
    ...modules.flatMap(({ module }) =>
      (module.commands ?? []).map((one) => [commandOf(one), moduleId(module.id)] as const),
    ),
  ]);
  // The name of a CLI is its own help alone, any other command also what is below it.
  const ownerOfCommand = (command: string): string | undefined => {
    for (let at = command; ; at = at.slice(0, at.lastIndexOf(" "))) {
      const owner = at === command || !names.includes(at) ? ownedCommands.get(at) : undefined;
      if (owner !== undefined || !at.includes(" ")) return owner;
    }
  };
  /** What of a tree is somebody's: the size, and the entries that show it. */
  const part = (
    sizes: ReadonlyMap<string, number>,
    isOwn: (at: string) => boolean,
    shown: (at: string) => string,
  ) => {
    const own = [...sizes].filter(([at]) => isOwn(at));
    return {
      size: sum(own.map(([, size]) => size)),
      entries: [...new Set(own.map(([at]) => shown(at)))],
    };
  };
  const reachOf = (id: string, texts: readonly string[] = []): Reach => {
    const read = new Set(texts.map(plain));
    return {
      files: part(
        measured.lines,
        (file) => ownerOf(file, ownedCode) === id,
        (file) => files.shownBy.get(file)!,
      ),
      data: part(
        measured.data?.bytes ?? new Map(),
        (file) => ownerOf(file, ownedData) === id,
        (file) => data.shownBy.get(file)!,
      ),
      cli: part(measured.commands, (command) => ownerOfCommand(command) === id, cli.idOf),
      skills: part(measured.texts, (file) => read.has(file), skills.idOf),
    };
  };

  /** What a plugin has in the trees. */
  const entriesOf = ({ code = [], commands = [], skills: texts = [] }: Owned): string[] => [
    ...new Set([
      ...[...measured.lines.keys()]
        .filter((file) => code.some((place) => isIn(file, plain(place))))
        .map((file) => files.shownBy.get(file)!),
      ...commands.map((command) => cli.idOf(commandOf(command))),
      ...texts.map((file) => skills.idOf(plain(file))),
    ]),
  ];
  const groups = (input.plugins?.groups ?? []).map(({ title, plugins }, at) => ({
    id: `group-${at + 1}`,
    title: text(title),
    plugins: plugins.map((plugin, index): ShippedPlugin => ({
      id: `${at + 1}-${index + 1}`,
      title: text(plugin.title),
      entries: entriesOf(plugin),
    })),
  }));

  const place = (id: string, parent: string | null, title: Text, line: Text) => ({
    id,
    parent,
    title,
    line,
    kind: "capability" as const,
    status: "shipped" as const,
    weight: 1 as const,
  });
  const nodes: CanvasNode[] = [
    ...input.layers.flatMap(({ place: at, title, modules: inside }) => {
      const group = moduleId(LAYER[at]);
      return [
        place(group, null, text(title), text("")),
        ...inside.map(({ id, title, line, icon }) => ({
          ...place(moduleId(id), group, text(title), text(line)),
          icon: icon as IconName,
        })),
      ];
    }),
    ...[{ name: project.name, url: project.url, icon: "cube" }, ...(input.repositories ?? [])].map(
      ({ name, url, icon = "folder" }) => ({
        ...place(repositoryId(name), null, text(name), text("")),
        kind: "repository" as const,
        icon: icon as IconName,
        ...(url !== null && { href: url }),
      }),
    ),
  ];

  const words = (language: Language): ProjectWords => {
    const say = (one: Words | undefined) => text(one)[language];
    return {
      title: `${project.name} Harness Map`,
      lead: say(project.lead),
      core: { title: say(core.title), loop: (core.loop ?? []).map(say) },
      links: Object.fromEntries(input.layers.map(({ place: at, link }) => [LAYER[at], say(link)])),
      plugins: {
        title: say(input.plugins?.title),
        from: say(input.plugins?.from),
        groups: Object.fromEntries(groups.map(({ id, title }) => [id, title[language]])),
      },
      data: say(input.data?.when),
    };
  };
  const link = (at: string | null) => (at === null ? null : hrefOf(at, project.url));
  return {
    project: { name: project.name, url: project.url },
    languages: input.languages,
    words: { zh: words("zh"), en: words("en") },
    measured: { commit: measured.commit, date: measured.date, files: measured.lines.size },
    canvas: {
      nodes,
      legends,
      reach: Object.fromEntries([
        [CORE, reachOf(CORE, core.skills)],
        ...modules.map(({ module }) => {
          const id = moduleId(module.id);
          return [id, reachOf(id, module.skills)];
        }),
      ]),
      shipped: Object.fromEntries(groups.map(({ id, plugins }) => [id, plugins])),
      relations: (input.repositories ?? []).map(({ relation: { from, to, label } }) => ({
        from: repositoryId(from),
        to: repositoryId(to),
        label: text(label),
      })),
      hub: repositoryId(project.name),
      fromHub: legends.map(({ id }) => id).filter((id) => id !== "data"),
      open: [...mostOf(files.entries, files.total), ...mostOf(skills.entries, 0)],
    },
    parts: {
      checklist: Object.fromEntries(
        modules.map(({ module: { id, documents } }) => [
          moduleId(id),
          Object.fromEntries(
            READERS.map((reader) => {
              const at = documents[reader];
              if (at === null) return [reader, null];
              const href = link(at)!;
              return [reader, { title: text(at), href: { zh: href, en: href } }];
            }),
          ) as PartsSource["checklist"][string],
        ]),
      ),
      downloads: (input.downloads ?? []).map(({ title, origin, mirror, fallback }, at) => ({
        id: `download-${at + 1}`,
        title: text(title),
        origin: text(origin),
        mirror: link(mirror),
        fallback: link(fallback),
      })),
      scenarios: input.scenarios.map((scenario) => ({
        ...place(`scenarios/${scenario.id}`, null, text(scenario.title), text(scenario.line)),
        kind: "scenario" as const,
        walk: {
          ...(scenario.needs && { needs: text(scenario.needs) }),
          steps: scenario.steps.map((step) => ({ do: text(step.do), see: text(step.see) })),
          ...(scenario.cleanUp && { cleanUp: text(scenario.cleanUp) }),
          metrics: Object.fromEntries(
            Object.entries(scenario.metrics).map(([metric, { name, unit, better }]) => [
              metric,
              { name: text(name), unit: text(unit), better },
            ]),
          ) as never,
          measured: scenario.measured ?? [],
          ...(scenario.how && { how: text(scenario.how) }),
        },
      })),
    },
  };
}
