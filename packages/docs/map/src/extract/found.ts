/** What the code itself puts on the map: code, plugins, Skills, commands, folders and files. */
import type { ExtractedData } from "../../../references/src/types";
import type { CodePlace, Fact, MapLink, MapNode, NodeKind, Text } from "../types";
import type { CodeCount } from "./facts";
import type { DataPaths } from "./files";
import type { FoundSkill } from "./skills";
import { layersOf, runsOn } from "./workspaces";
import type { PinnedPlugin, Workspace } from "./workspaces";

/** One thing found in the code, before content has a say in how it reads and where it sits. */
export interface FoundPlace {
  source: string;
  kind: NodeKind;
  /** Where it goes when no content file places it. */
  id: string;
  parent: string;
  title: Text;
  line: Text;
  facts: Fact[];
  code: CodePlace[];
  links: MapLink[];
  layer?: number;
  size?: number;
  /** Package name of a workspace, for the edges between them. */
  workspace?: Workspace;
  /** Repository file that defines it, when it is not a whole package. */
  file?: string;
}

/** Groups that hold what has no place of its own yet. */
export const DEFAULT_GROUPS: Record<string, Pick<MapNode, "parent" | "title" | "line">> = {
  "libraries/packages": {
    parent: "libraries",
    title: { zh: "包", en: "Packages" },
    line: { zh: "由库组成的程序和工具。", en: "The programs and tools built on the libraries." },
  },
  "extensions/plugins": {
    parent: "extensions",
    title: { zh: "内置插件", en: "Built-in plugins" },
    line: { zh: "随产品一起发布的插件。", en: "The plugins that ship with the product." },
  },
  "engine/disk": {
    parent: "engine",
    title: { zh: "磁盘上的数据", en: "What is on disk" },
    line: { zh: "数据目录里有什么。", en: "What the data folder holds." },
  },
  "entrances/cli": {
    parent: "entrances",
    title: { zh: "CLI", en: "CLI" },
    line: { zh: "在终端里完成同样的事。", en: "The same work from a terminal." },
  },
};

const grouped = (count: number) => count.toLocaleString("en-US");

const LABELS = {
  dependsOn: { zh: "依赖", en: "Depends on" },
  shares: { zh: "只引用类型或界面", en: "Shares types or interface with" },
  usedBy: { zh: "被谁使用", en: "Used by" },
  size: { zh: "规模", en: "Size" },
  entries: { zh: "导出入口", en: "Entry points" },
  external: { zh: "外部依赖", en: "Outside dependencies" },
  npm: { zh: "npm 包", en: "npm package" },
  registered: { zh: "注册于", en: "Registered in" },
  slot: { zh: "接入点", en: "Enters by" },
  package: { zh: "所在的包", en: "Package" },
  subcommands: { zh: "子命令", en: "Subcommands" },
  options: { zh: "选项", en: "Options" },
  ships: { zh: "随产品发布", en: "Ships with the product" },
  preinstalled: { zh: "预装", en: "Preinstalled" },
  skills: { zh: "Skill", en: "Skills" },
  hooks: { zh: "Hook 时机", en: "Hooks into" },
  commands: { zh: "CLI 命令", en: "CLI commands" },
  routes: { zh: "HTTP 路由", en: "HTTP routes" },
  workbenches: { zh: "工作台", en: "Workbenches" },
} satisfies Record<string, Text>;

const same = (value: string): Text => ({ zh: value, en: value });
const list = (values: readonly string[]): Text => ({
  zh: values.join("、"),
  en: values.join(", "),
});

/** One sentence of at most `max` characters: a manifest's description is often a paragraph. */
export function firstSentence(text: string, max: number): string {
  const sentence = /^[\s\S]*?(?:[。！？]|[.!?](?=\s|$)|$)/.exec(text.trim())?.[0] ?? "";
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:，；：—-]+$/, "")}…`;
}

/** A command as it is typed: `server.status` is `penguin server status`. */
const typed = (name: string) => `penguin ${name.replaceAll(".", " ")}`;

/** Every command a person can type: a command with subcommands counts as those. */
export function commandLeaves(data: ExtractedData): string[] {
  const names = data.cliCommands.map((command) => command.name.replaceAll(".", " "));
  const all = new Set([
    ...names,
    ...data.cliCommands.flatMap((command) =>
      command.subcommands.map((name) => name.replace(/\s*[<[].*$/, "")),
    ),
  ]);
  return [...all].filter((name) => ![...all].some((other) => other.startsWith(`${name} `))).sort();
}

type Contribution = Record<string, unknown>;

/** What each plugin contributes, by the slot it enters. */
export function pluginSlots(data: ExtractedData): Map<string, Map<string, Contribution[]>> {
  const plugins = new Map<string, Map<string, Contribution[]>>();
  for (const node of [...data.modules, ...data.components]) {
    if (node.area !== "plugin") continue;
    const slots = plugins.get(node.pkgSub) ?? new Map<string, Contribution[]>();
    plugins.set(node.pkgSub, slots);
    for (const [slot, entries] of Object.entries(node.contributes)) {
      if (!Array.isArray(entries)) continue;
      slots.set(slot, [...(slots.get(slot) ?? []), ...(entries as Contribution[])]);
    }
  }
  return plugins;
}

export function codeCounts(
  data: ExtractedData,
  workspaces: readonly Workspace[],
  skills: readonly FoundSkill[],
): Record<CodeCount, number> {
  const within = (root: string) => workspaces.filter((item) => item.root === root).length;
  return {
    libraries: within("library"),
    packages: within("packages"),
    plugins: within("plugins"),
    commands: commandLeaves(data).length,
    dependencies: new Set(workspaces.flatMap((item) => item.external)).size,
    // Those of the product: `.agents/skills` is for the people who work on it.
    skills: skills.filter((skill) => skill.owner !== ".agents").length,
  };
}

/** The generated code pages of a file: `/map/code/…`, its modules and interfaces first. */
export function codePages(data: ExtractedData): Map<string, MapLink[]> {
  const pages = new Map<string, MapLink[]>();
  const add = (file: string, label: string, href: string) => {
    const links = pages.get(file) ?? [];
    links.push({ label: same(label), href: `/map/code/${href}` });
    pages.set(file, links);
  };
  for (const item of data.modules) add(item.file, item.name, `modules/${item.slug}/`);
  for (const item of data.components) add(item.file, item.name, item.href);
  for (const item of data.ifaces) add(item.file, item.name, `interfaces/${item.slug}/`);
  for (const item of data.httpContribs)
    add(item.file, item.entries[0]?.prefix ?? item.cls, `apis/http/${item.slug}/`);
  for (const item of data.cliCommands) add(item.file, typed(item.name), `apis/cli/${item.slug}/`);
  return pages;
}

function foundWorkspaces(
  data: ExtractedData,
  workspaces: readonly Workspace[],
): { places: FoundPlace[]; cycles: string[][] } {
  const byName = new Map(workspaces.map((item) => [item.name, item]));
  const usedBy = new Map<string, Workspace[]>();
  for (const item of workspaces) {
    for (const target of [...item.imports.keys()].filter((name) => runsOn(item, name)))
      usedBy.set(target, [...(usedBy.get(target) ?? []), item]);
  }
  const layers = new Map<string, number>();
  const cycles: string[][] = [];
  for (const root of ["library", "packages"]) {
    const graph = new Map(
      workspaces
        .filter((item) => item.root === root)
        .map((item) => [
          item.name,
          [...item.imports.keys()].filter(
            (name) => byName.get(name)?.root === root && runsOn(item, name),
          ),
        ]),
    );
    const result = layersOf(graph);
    for (const [name, layer] of result.layers) layers.set(name, layer);
    cycles.push(...result.cycles);
  }

  const slotsOf = pluginSlots(data);
  const places = workspaces.map((item): FoundPlace => {
    const facts: Fact[] = [];
    const add = (label: Text, values: readonly string[]) => {
      if (values.length > 0) facts.push({ label, value: list(values) });
    };
    const shortNames = (names: Iterable<string>) =>
      [...names].map((name) => byName.get(name)!.dir).sort();
    const base = {
      code: [{ path: item.dir, role: { zh: "源码", en: "Source" } }],
      workspace: item,
      size: item.lines,
    };
    const size: Fact = {
      label: LABELS.size,
      value: {
        zh: `${grouped(item.files)} 个文件，${grouped(item.lines)} 行`,
        en: `${grouped(item.files)} files, ${grouped(item.lines)} lines`,
      },
    };

    if (item.root === "plugins") {
      const slots = slotsOf.get(item.short) ?? new Map<string, Contribution[]>();
      const entries = (slot: string) => slots.get(slot) ?? [];
      const texts = (slot: string, key: string) =>
        entries(slot)
          .map((entry) => entry[key])
          .filter((value): value is string => typeof value === "string");
      const card = entries("PluginLibraryModule.cards")[0] ?? {};
      const say = (key: string) => (typeof card[key] === "string" ? card[key] : undefined);
      const title = say("title") ?? item.short;
      const short = say("shortDescription") ?? item.description;
      facts.push({ label: LABELS.npm, value: same(item.name), path: `${item.dir}/package.json` });
      const ships = workspaces.some(
        (other) => other.dir === "packages/server" && other.declared.includes(item.name),
      );
      facts.push({
        label: LABELS.ships,
        value: ships
          ? { zh: "是", en: "Yes" }
          : { zh: "否，单独安装", en: "No, installed on its own" },
      });
      // The card's own rule (library/plugin/src/preinstall.ts): `true` in so many words is every
      // Project, `false` is none, and saying nothing is the default Agent of a new Project.
      facts.push({
        label: LABELS.preinstalled,
        value:
          card.preinstall === true
            ? { zh: "每个 Project", en: "In every Project" }
            : card.preinstall === false
              ? { zh: "否", en: "No" }
              : { zh: "随默认 Agent", en: "With the default Agent" },
      });
      add(LABELS.skills, texts("PluginLibraryModule.skills", "name"));
      add(LABELS.hooks, [
        ...new Set(
          entries("PluginLibraryModule.hooks").flatMap((entry) =>
            Object.keys(entry).filter((key) => Array.isArray(entry[key])),
          ),
        ),
      ]);
      add(
        LABELS.commands,
        data.cliCommands
          .filter((command) => command.file.startsWith(`${item.dir}/`))
          .map((command) => typed(command.name)),
      );
      add(LABELS.routes, texts("HttpModule.routes", "prefix"));
      add(LABELS.workbenches, texts("PluginLibraryModule.workbenches", "id"));
      add(LABELS.slot, [...slots.keys()].filter((slot) => !slot.endsWith("Module.cards")).sort());
      facts.push(size);
      return {
        ...base,
        source: `plugin:${item.short}`,
        kind: "plugin",
        id: `extensions/plugins/${item.short}`,
        parent: "extensions/plugins",
        title: { zh: say("titleZh") ?? title, en: title },
        line: {
          zh: firstSentence(say("shortDescriptionZh") ?? short, 30),
          en: firstSentence(short, 80),
        },
        facts,
        links: [],
      };
    }

    const imported = [...item.imports.keys()];
    add(LABELS.dependsOn, shortNames(imported.filter((name) => runsOn(item, name))));
    add(LABELS.shares, shortNames(imported.filter((name) => !runsOn(item, name))));
    add(LABELS.usedBy, shortNames((usedBy.get(item.name) ?? []).map((user) => user.name)));
    facts.push(size, { label: LABELS.entries, value: same(String(item.entries)) });
    add(LABELS.external, item.external);
    const library = item.root === "library";
    return {
      ...base,
      source: `${library ? "library" : "package"}:${item.short}`,
      kind: library ? "library" : "package",
      id: library ? `libraries/${item.short}` : `libraries/packages/${item.short}`,
      parent: library ? "libraries" : "libraries/packages",
      title: same(item.short),
      line: {
        zh: firstSentence(item.description, 30),
        en: firstSentence(item.description, 80),
      },
      layer: layers.get(item.name),
      facts,
      links: data.modules
        .filter((module) => module.file.startsWith(`${item.dir}/`))
        .slice(0, 8)
        .map((module) => ({ label: same(module.name), href: `/map/code/modules/${module.slug}/` })),
    };
  });
  return { places, cycles };
}

/** One place per first word: `penguin server` holds `server.status` and `server.stop`. */
function foundCommands(data: ExtractedData): FoundPlace[] {
  const groups = new Map<string, ExtractedData["cliCommands"]>();
  for (const command of data.cliCommands) {
    const word = command.name.split(".")[0]!;
    groups.set(word, [...(groups.get(word) ?? []), command]);
  }
  return [...groups].map(([word, commands]): FoundPlace => {
    const main = commands.find((command) => command.name === word) ?? commands[0]!;
    const whole = main.name === word;
    const below = [
      ...commands
        .filter((command) => command !== main || !whole)
        .map((command) => command.name.replaceAll(".", " ")),
      ...commands.flatMap((command) => command.subcommands),
    ].map((name) => name.replace(`${word} `, ""));
    const options = new Set(commands.flatMap((command) => command.options.map((o) => o.flag)));
    return {
      source: `command:${word}`,
      kind: "command",
      id: `entrances/cli/${word}`,
      parent: "entrances/cli",
      title: same(typed(word)),
      line: whole
        ? {
            zh: firstSentence(main.briefZh || main.brief, 30),
            en: firstSentence(main.brief, 80),
          }
        : {
            zh: `${commands.length} 个同组的命令。`,
            en: `A group of ${commands.length} commands.`,
          },
      facts: [
        {
          label: LABELS.registered,
          value: same(main.cls ?? main.file),
          path: main.file,
          line: main.line,
        },
        { label: LABELS.slot, value: same(main.slot) },
        { label: LABELS.package, value: same(main.pkg) },
        ...(below.length > 0 ? [{ label: LABELS.subcommands, value: list(below) }] : []),
        ...(options.size > 0 ? [{ label: LABELS.options, value: same(String(options.size)) }] : []),
      ],
      code: [
        {
          path: main.file,
          symbol: main.cls ?? undefined,
          line: main.line,
          role: { zh: "定义命令并注册", en: "Defines and registers it" },
        },
      ],
      links: commands.slice(0, 8).map((command) => ({
        label: same(typed(command.name)),
        href: `/map/code/apis/cli/${command.slug}/`,
      })),
      file: main.file,
    };
  });
}

/** Root folders the map already shows by what is in them: libraries, packages, plugins. */
export const SHOWN_BY_CONTENTS = ["library", "packages", "plugins"];

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const SKILL_FILE: Text = { zh: "Skill 的内容", en: "What the Skill says" };

function foundSkill({ owner, name, dir, description }: FoundSkill): FoundPlace {
  const ofPlugin = owner !== ".agents";
  return {
    source: `skill:${owner}/${name}`,
    kind: "skill",
    id: ofPlugin ? `extensions/skills/${owner}/${name}` : `libraries/folders/agents/${name}`,
    parent: ofPlugin ? `extensions/plugins/${owner}` : "libraries/folders/agents",
    title: same(name),
    line: { zh: firstSentence(description, 30), en: firstSentence(description, 80) },
    facts: [],
    code: [{ path: `${dir}/SKILL.md`, role: SKILL_FILE }],
    links: [],
  };
}

const foundPin = ({ short, repository }: PinnedPlugin): FoundPlace => ({
  source: `plugin:${short}`,
  kind: "plugin",
  id: `extensions/plugins/${short}`,
  parent: "extensions/plugins",
  title: same(short),
  line: same(short),
  facts: [{ label: LABELS.ships, value: { zh: "是", en: "Yes" } }],
  code: [
    {
      path: "packages/server/package.json",
      role: { zh: "锁定随产品发布的版本", en: "Pins the version that ships" },
    },
  ],
  links: [
    { label: { zh: "源码仓库", en: "Its repository" }, href: `https://github.com/${repository}` },
  ],
});

const foundFolder = (name: string): FoundPlace => ({
  source: `folder:${name}`,
  kind: "folder",
  id: `libraries/folders/${slug(name)}`,
  parent: "libraries",
  title: same(`${name}/`),
  line: same(`${name}/`),
  facts: [],
  code: [{ path: name, role: { zh: "文件夹", en: "The folder" } }],
  links: [],
});

const foundFile = ([file, code]: [string, CodePlace[]]): FoundPlace => ({
  source: `file:${file}`,
  kind: "file",
  // `.cache/` and `cache/` are two folders.
  id: `engine/disk/${slug(file.replace(/^\./, "dot-"))}`,
  parent: "engine/disk",
  title: same(file.split("/").at(-1)!),
  line: { zh: firstSentence(file, 30), en: firstSentence(file, 80) },
  facts: [],
  code,
  links: [],
});

export interface CodeFindings {
  data: ExtractedData;
  workspaces: readonly Workspace[];
  skills: readonly FoundSkill[];
  folders: readonly string[];
  files: DataPaths;
  pins: readonly PinnedPlugin[];
}

export function findPlaces({ data, workspaces, skills, folders, files, pins }: CodeFindings): {
  places: FoundPlace[];
  cycles: string[][];
} {
  const { places, cycles } = foundWorkspaces(data, workspaces);
  return {
    places: [
      ...places,
      ...pins.map(foundPin),
      ...foundCommands(data),
      ...folders.filter((name) => !SHOWN_BY_CONTENTS.includes(name)).map(foundFolder),
      ...skills.map(foundSkill),
      ...[...files].map(foundFile),
    ],
    cycles,
  };
}
