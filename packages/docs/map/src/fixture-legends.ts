/** The four trees of the fixture and what each component lights in them. The numbers are examples. */
import { fixtureFootprints, fixtureLines } from "./fixture-footprints";
import type { Legend, LegendEntry, LegendId, Reach } from "./types";

type Sizes = Record<string, number>;

const entry = (id: string, name: string, size: number, inside: LegendEntry[] = []): LegendEntry => {
  const children = [...inside].sort((a, b) => b.size - a.size);
  return {
    id,
    name,
    size: children.reduce((all, child) => all + child.size, size),
    ...(children.length > 0 && { children }),
  };
};

const folder = (id: string, name: string, own: number, inside: Sizes = {}): LegendEntry =>
  entry(
    id,
    `${name}/`,
    own,
    Object.entries(inside).map(([child, size]) => entry(`${id}/${child}`, `${child}/`, size)),
  );

const command = (name: string, own: number, inside: Sizes = {}): LegendEntry =>
  entry(
    `entrances/cli/${name}`,
    name,
    own,
    Object.entries(inside).map(([child, size]) =>
      entry(`entrances/cli/${name}/${child}`, child, size),
    ),
  );

const plugin = (name: string, skills: Sizes): LegendEntry => {
  const inside = Object.entries(skills).map(([skill, size]) =>
    entry(`extensions/skills/${name}/${skill}`, skill, size),
  );
  // One Skill is the plugin's own line.
  const only = inside.length === 1 ? inside[0]!.size : 0;
  return entry(`extensions/plugins/${name}`, name, only, only ? [] : inside);
};

export const OTHER_REPOSITORIES: Sizes = {
  "penguin-harness-apps": 134_740,
  "model-message-stream-protocol": 70_384,
  "penguin-harness-rsi-platform": 14_114,
  "penguin-harness-community": 7_955,
  "penguin-harness-plugins": 6_657,
  "penguin-harness-benchmark": 1_744,
};

const ENTRIES: Record<LegendId, LegendEntry[]> = {
  repositories: Object.entries({ "penguin-harness": fixtureLines.all, ...OTHER_REPOSITORIES }).map(
    ([name, lines]) => entry(`repositories/${name}`, name, lines),
  ),
  files: [
    folder("engine", "packages", 3, {
      web: 739,
      server: 447,
      core: 311,
      cli: 95,
      amsp: 44,
      a2ui: 34,
    }),
    folder("libraries", "library", 0, {
      session: 422,
      plugin: 202,
      agent: 152,
      machine: 121,
      model: 107,
      messaging: 96,
      project: 94,
      workbench: 87,
      terminal: 57,
      http: 55,
      workspace: 48,
      observability: 44,
      cli: 21,
      scope: 18,
    }),
    folder("extensions/plugins", "plugins", 0, {
      "browser-automation": 180,
      "multimodal-tools": 46,
      "task-manager": 31,
      goal: 7,
    }),
    folder("files/scripts", "scripts", 109),
    entry("files/root", "./", 27),
  ],
  cli: [
    command("browser", 910, { exec: 1_179, type: 1_084, click: 1_002, open: 558 }),
    command("agent", 702, { create: 1_060, export: 1_186, import: 673, ls: 361 }),
    command("tools", 1_322, { t2i: 1_091, i2t: 513, search: 382 }),
    command("session", 1_256, { input: 936, log: 835, ls: 612 }),
    command("schedule", 793, { add: 1_521, ls: 443, rm: 453 }),
    command("plugin", 1_812, { install: 848, list: 455 }),
    command("run", 2_154),
    command("chat", 1_672),
    command("cost", 699),
    command("project", 226, { ls: 334 }),
  ],
  skills: [
    plugin("agent-development", {
      "penguin-plugin": 74_876,
      "unified-llm-api": 27_660,
      "agent-initialization": 15_220,
    }),
    plugin("browser-automation", { "browser-automation": 16_943 }),
    plugin("multimodal-tools", { "deep-research": 11_819, "multimodal-tools": 4_727 }),
    plugin("task-manager", { "task-manager": 3_074 }),
  ],
};

export const fixtureLegends: Legend[] = (Object.keys(ENTRIES) as LegendId[]).map((id) => {
  const entries = [...ENTRIES[id]].sort((a, b) => b.size - a.size);
  return {
    id,
    total: entries.reduce((all, { size }) => all + size, 0),
    ...(id === "repositories" && { measured: "2026-12-22" }),
    entries,
  };
});

const [HERE, APPS, MMSP] = [
  "repositories/penguin-harness",
  "repositories/penguin-harness-apps",
  "repositories/model-message-stream-protocol",
];
type Lit = Partial<Record<LegendId, string[]>>;
const LIT: Record<string, Lit> = {
  chat: {
    files: ["libraries/session", "engine/core"],
    cli: ["entrances/cli/run", "entrances/cli/chat"],
  },
  a2ui: { repositories: [APPS!], files: ["engine/a2ui"] },
  machines: { files: ["libraries/machine"] },
  project: { files: ["libraries/project"], cli: ["entrances/cli/project"] },
  agent: {
    repositories: [APPS!],
    files: ["libraries/agent"],
    cli: ["entrances/cli/agent"],
    skills: ["extensions/skills/agent-development/agent-initialization"],
  },
  workspace: { files: ["libraries/workspace"] },
  session: { files: ["libraries/session"], cli: ["entrances/cli/session"] },
  search: { repositories: [MMSP!], cli: ["entrances/cli/tools/search"] },
  multimodal: {
    repositories: [MMSP!],
    files: ["extensions/plugins/multimodal-tools"],
    cli: ["entrances/cli/tools/t2i", "entrances/cli/tools/i2t"],
    skills: ["extensions/skills/multimodal-tools/multimodal-tools"],
  },
  model: {
    repositories: [MMSP!],
    files: ["libraries/model"],
    skills: ["extensions/skills/agent-development/unified-llm-api"],
  },
  plugins: {
    repositories: [APPS!, "repositories/penguin-harness-plugins"],
    files: ["libraries/plugin"],
    cli: ["entrances/cli/plugin"],
    skills: ["extensions/skills/agent-development/penguin-plugin"],
  },
  "app-center": { repositories: [APPS!], files: ["libraries/workbench"] },
  cost: { files: ["libraries/observability"], cli: ["entrances/cli/cost"] },
  resources: {
    files: ["extensions/plugins/task-manager"],
    skills: ["extensions/plugins/task-manager"],
  },
  "file-browser": { files: ["libraries/workspace"] },
  terminal: { files: ["libraries/terminal"] },
  trigger: { files: ["libraries/session"], cli: ["entrances/cli/schedule"] },
  browser: {
    files: ["extensions/plugins/browser-automation"],
    cli: ["entrances/cli/browser"],
    skills: ["extensions/plugins/browser-automation"],
  },
  world: { files: ["libraries/messaging"] },
};

/** The entries named and all below them, not the folders around them; the size of the named. */
function light(tree: LegendId, named: readonly string[]): Reach[LegendId] {
  const entries: string[] = [];
  let size = 0;
  const visit = (list: readonly LegendEntry[], above: boolean): void => {
    for (const { id, size: own, children = [] } of list) {
      const wanted = above || named.includes(id);
      if (wanted) entries.push(id);
      if (wanted && !above) size += own;
      visit(children, wanted);
    }
  };
  visit(ENTRIES[tree], false);
  return { size, entries };
}

export const fixtureReach: Record<string, Reach> = Object.fromEntries(
  Object.entries(fixtureFootprints).map(([id, { lines }]) => {
    const lit = LIT[id.slice(id.lastIndexOf("/") + 1)] ?? {};
    return [
      id,
      {
        repositories: {
          size: lines,
          entries: light("repositories", [HERE!, ...(lit.repositories ?? [])]).entries,
        },
        files: light("files", lit.files ?? []),
        cli: light("cli", lit.cli ?? []),
        skills: light("skills", lit.skills ?? []),
      },
    ];
  }),
);
