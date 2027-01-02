/** The four trees of the fixture and what each component lights in them. The numbers are examples. */
import { fixtureFootprints } from "./fixture-footprints";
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

/** A folder of the data folder; its children keep their place when they are empty. */
const disk = (id: string, name: string, own: number, inside: LegendEntry[] = []): LegendEntry =>
  entry(`engine/disk/${id}`, name, own, inside);

const ENTRIES: Record<LegendId, LegendEntry[]> = {
  files: [
    folder("engine", "packages", 249, {
      web: 61_337,
      server: 37_101,
      core: 25_813,
      cli: 7_885,
      amsp: 3_652,
      a2ui: 2_822,
    }),
    folder("libraries", "library", 0, {
      session: 35_026,
      plugin: 16_766,
      agent: 12_616,
      machine: 10_043,
      model: 8_881,
      messaging: 7_968,
      project: 7_802,
      workbench: 7_221,
      terminal: 4_731,
      http: 4_565,
      workspace: 3_984,
      observability: 3_652,
      cli: 1_743,
      scope: 1_494,
    }),
    folder("extensions/plugins", "plugins", 0, {
      "browser-automation": 14_940,
      "multimodal-tools": 3_818,
      "task-manager": 2_573,
      goal: 581,
    }),
    folder("files/scripts", "scripts", 9_047),
    entry("files/root", "./", 2_241),
  ],
  data: [
    disk("project", "projects/<project>/", 0, [
      disk("project-config", ".project_config.toml", 4_190),
      disk("agent", "agents/<agent>/", 0, [
        disk("agent-state", "agent_state/", 4_190, [
          disk("skills", "skills/", 402_240),
          disk("agents-md", "AGENTS.md", 4_190),
          disk("system-config", "system_config.yaml", 4_190),
          disk("memory", "memory/<scope>/", 0),
          disk("schedule", "schedule/", 0),
        ]),
        disk("traces", "traces/", 4_190),
        disk("scratchpad", "scratchpad/<session>/", 0),
      ]),
    ]),
    disk("web-db", "web.db", 4_190),
    disk("machines", "machines/", 0),
  ],
  cli: [
    command("browser", 608, { exec: 261, type: 253, click: 239, open: 148 }),
    command("agent", 160, { create: 228, export: 276, import: 153, ls: 86 }),
    command("tools", 282, { t2i: 269, i2t: 129, search: 96 }),
    command("session", 236, { input: 217, log: 196, ls: 146 }),
    command("schedule", 155, { add: 364, ls: 107, rm: 110 }),
    command("plugin", 314, { install: 193, list: 107 }),
    command("run", 449),
    command("chat", 337),
    command("cost", 185),
    command("project", 55, { ls: 78 }),
  ],
  skills: [
    plugin("agent-development", {
      "penguin-plugin": 18_071,
      "unified-llm-api": 6_915,
      "agent-initialization": 3_508,
    }),
    plugin("browser-automation", { "browser-automation": 4_140 }),
    plugin("multimodal-tools", { "deep-research": 2_782, "multimodal-tools": 1_169 }),
    plugin("task-manager", { "task-manager": 804 }),
    {
      ...entry("prompt", "system_prompt", 0, [
        {
          ...entry("prompt/template", "Base prompt", 2_412),
          title: { zh: "基础提示词", en: "Base prompt" },
        },
        {
          ...entry("prompt/skills", "List of Skills", 88, [
            entry("prompt/skills/penguin-sdk", "penguin-sdk", 233),
            entry("prompt/skills/browser-automation", "browser-automation", 177),
          ]),
          title: { zh: "Skill 列表", en: "List of Skills" },
        },
      ]),
      title: { zh: "默认系统提示词", en: "Default system prompt" },
    },
  ],
};

export const fixtureLegends: Legend[] = (Object.keys(ENTRIES) as LegendId[]).map((id) => {
  const entries = [...ENTRIES[id]].sort((a, b) => b.size - a.size);
  return {
    id,
    total: entries.reduce((all, { size }) => all + size, 0),
    ...(id === "data" && { measured: "2026-12-22" }),
    ...(["cli", "skills"].includes(id) && { encoding: "o200k_base" }),
    entries,
  };
});

type Lit = Partial<Record<LegendId, string[]>>;
const LIT: Record<string, Lit> = {
  chat: {
    files: ["libraries/session", "engine/core"],
    cli: ["entrances/cli/run", "entrances/cli/chat"],
  },
  a2ui: { files: ["engine/a2ui"] },
  machines: { files: ["libraries/machine"], data: ["engine/disk/machines"] },
  project: {
    files: ["libraries/project"],
    data: ["engine/disk/project-config"],
    cli: ["entrances/cli/project"],
  },
  agent: {
    files: ["libraries/agent"],
    data: ["engine/disk/agent-state"],
    cli: ["entrances/cli/agent"],
    skills: ["extensions/skills/agent-development/agent-initialization"],
  },
  workspace: { files: ["libraries/workspace"] },
  session: {
    files: ["libraries/session"],
    data: ["engine/disk/traces"],
    cli: ["entrances/cli/session"],
  },
  search: { cli: ["entrances/cli/tools/search"] },
  multimodal: {
    files: ["extensions/plugins/multimodal-tools"],
    cli: ["entrances/cli/tools/t2i", "entrances/cli/tools/i2t"],
    skills: ["extensions/skills/multimodal-tools/multimodal-tools"],
  },
  model: {
    files: ["libraries/model"],
    skills: ["extensions/skills/agent-development/unified-llm-api"],
  },
  plugins: {
    files: ["libraries/plugin"],
    cli: ["entrances/cli/plugin"],
    skills: ["extensions/skills/agent-development/penguin-plugin"],
  },
  "app-center": { files: ["libraries/workbench"] },
  cost: { files: ["libraries/observability"], cli: ["entrances/cli/cost"] },
  resources: {
    files: ["extensions/plugins/task-manager"],
    skills: ["extensions/plugins/task-manager"],
  },
  "file-browser": { files: ["libraries/workspace"] },
  terminal: { files: ["libraries/terminal"] },
  trigger: {
    files: ["libraries/session"],
    data: ["engine/disk/schedule"],
    cli: ["entrances/cli/schedule"],
  },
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
  Object.keys(fixtureFootprints).map((id) => {
    const lit = LIT[id.slice(id.lastIndexOf("/") + 1)] ?? {};
    return [
      id,
      {
        files: light("files", lit.files ?? []),
        data: light("data", lit.data ?? []),
        cli: light("cli", lit.cli ?? []),
        skills: light("skills", lit.skills ?? []),
      },
    ];
  }),
);
