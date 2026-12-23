/**
 * The Code view: the modules as the Spring Framework draws its own, and the commands as `--help`
 * prints them. It says which frame holds what by rule, never by a list where a rule will do, so a
 * new library, package or command is in the picture the day it exists. How each reads, what it
 * uses and how large it is all come from the repository.
 */
import type { AtlasIndex, BudgetKey, NodeSummary, Text } from "../../../../../docs/map/src/types";
import type { NodeIndex, Tone, ViewData } from "./types";

const t = (zh: string, en: string): Text => ({ zh, en });

export interface ModuleFrame {
  id: string;
  /** The place the whole frame is, when it is one: its title opens it. */
  place?: string;
  title: Text;
  tone: Tone;
  modules: NodeSummary[];
}

/** The programs people run, and the ones only this repository uses. The rest is what they share. */
const PROGRAMS = ["engine/web", "engine/desktop", "engine/cli", "engine/server"];
const PROGRAMS_BESIDE = ["engine/browser-extension"];
const SITE = ["engine/landing", "engine/docs", "engine/ui-gallery"];

const NAMED_MODULES = [...PROGRAMS, ...PROGRAMS_BESIDE, ...SITE];

const byHeight = (a: NodeSummary, b: NodeSummary) =>
  (b.layer ?? 0) - (a.layer ?? 0) || a.title.en.localeCompare(b.title.en);

/** The frames from top to bottom: whatever stands on others is above them. */
export function moduleFrames(nodes: NodeIndex): ModuleFrame[] {
  const all = [...nodes.values()];
  const packages = all.filter((node) => node.kind === "package");
  const libraries = all.filter((node) => node.kind === "library").sort(byHeight);
  const named = (ids: string[]) => ids.flatMap((id) => nodes.get(id) ?? []);
  // Eleven layers are more than an eye takes in: the top three join things, the lowest two are
  // what everything uses.
  const top = Math.max(0, ...libraries.map((node) => node.layer ?? 0)) - 2;
  const at = (node: NodeSummary) => node.layer ?? 0;
  return [
    {
      id: "programs",
      title: t("程序", "Programs"),
      tone: "entrance",
      modules: named([...PROGRAMS, ...PROGRAMS_BESIDE]),
    },
    {
      id: "site",
      title: t("网站与开发工具", "Site and dev tools"),
      tone: "outside",
      modules: named(SITE),
    },
    {
      id: "assembly",
      title: t("装配库", "Assembly libraries"),
      tone: "library",
      modules: libraries.filter((node) => at(node) >= top),
    },
    {
      id: "domains",
      place: "libraries",
      title: t("领域库", "Domain libraries"),
      tone: "library",
      modules: libraries.filter((node) => at(node) < top && at(node) > 1),
    },
    {
      id: "base",
      title: t("基础库", "Base libraries"),
      tone: "library",
      modules: libraries.filter((node) => at(node) <= 1 && at(node) < top),
    },
    {
      id: "foundation",
      place: "engine/packages",
      title: t("基础包", "Foundation packages"),
      tone: "engine",
      // The engine first: the others are its formats and the interface's parts.
      modules: packages
        .filter((node) => !NAMED_MODULES.includes(node.id))
        .sort((a, b) => (b.size ?? 0) - (a.size ?? 0)),
    },
  ];
}

export const BUDGET_TITLES: Record<BudgetKey, Text> = {
  libraries: t("库", "Libraries"),
  packages: t("包", "Packages"),
  commands: t("命令", "Commands"),
  dependencies: t("外部依赖", "Outside dependencies"),
};

export interface CommandGroup {
  title: Text;
  commands: NodeSummary[];
}

/** The view's own words. */
export const CODE_WORDS = {
  lines: t("行", "lines"),
  limits: t("今天的数量和上限", "Counts today, and their limits"),
  howToRead: t(
    "上面的用到下面的。点一个方块，看它用到谁、谁用到它。",
    "The upper blocks use the lower ones. Click a module to see what it uses and what uses it.",
  ),
  uses: t("它用到的", "It uses"),
  usedBy: t("用到它的", "Used by"),
  subcommands: t("子命令", "Subcommands"),
};

const GROUPS: { title: Text; words: string[] }[] = [
  {
    title: t("交给 Agent 做事", "Put an Agent to work"),
    words: ["run", "chat", "session", "schedule", "org"],
  },
  {
    title: t("设置 Agent 和模型", "Set up Agents and models"),
    words: ["agent", "project", "config", "plugin"],
  },
  {
    title: t("给 Agent 用的工具", "Tools an Agent uses"),
    words: ["browser", "computer", "tools", "exec"],
  },
  {
    title: t("用量与数据", "Usage and data"),
    words: ["cost", "storage", "backup"],
  },
  {
    title: t("服务与版本", "The server and its version"),
    words: ["server", "web", "auth", "update", "version"],
  },
];
const OTHER = t("其他", "Other");

export const CLI = "entrances/cli";
const NAMED_COMMANDS = GROUPS.flatMap(({ words }) => words.map((word) => `${CLI}/${word}`));

/** The first words after `penguin`, by what a person wants to do; one nobody grouped comes last. */
export function commandGroups(nodes: NodeIndex): CommandGroup[] {
  const named = new Set(NAMED_COMMANDS);
  const rest = [...nodes.values()].filter(({ kind, id }) => kind === "command" && !named.has(id));
  return [
    ...GROUPS.map(({ title, words }) => ({
      title,
      commands: words.flatMap((word) => nodes.get(`${CLI}/${word}`) ?? []),
    })),
    { title: OTHER, commands: rest },
  ].filter(({ commands }) => commands.length > 0);
}

/** What a module uses and what uses it, one step each way, among the modules. */
export function relationsOf(
  id: string | null,
  nodes: NodeIndex,
  index: AtlasIndex | null,
): { uses: ReadonlySet<string>; usedBy: ReadonlySet<string> } {
  const isModule = (one: string) => ["library", "package"].includes(nodes.get(one)?.kind ?? "");
  const edges = (index?.edges ?? []).filter(
    ({ from, to, kind }) => kind === "uses" && isModule(from) && isModule(to),
  );
  return {
    uses: new Set(edges.filter(({ from }) => from === id).map(({ to }) => to)),
    usedBy: new Set(edges.filter(({ to }) => to === id).map(({ from }) => from)),
  };
}

export const code: ViewData = {
  places: (nodes) => [
    ...moduleFrames(nodes).flatMap(({ place, modules }) => [
      ...(place ? [place] : []),
      ...modules.map(({ id }) => id),
    ]),
    CLI,
    ...commandGroups(nodes).flatMap(({ commands }) => commands.map(({ id }) => id)),
  ],
  near(id, nodes, index) {
    const { uses, usedBy } = relationsOf(id, nodes, index);
    // A command lives in one module, the one that registers it.
    const isCommand = (one: string) => nodes.get(one)?.kind === "command";
    const registers = (index?.edges ?? []).filter(
      ({ from, to, kind }) => kind === "uses" && isCommand(from) && (from === id || to === id),
    );
    return [...uses, ...usedBy, ...registers.flatMap(({ from, to }) => [from, to])];
  },
};
