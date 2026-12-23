/**
 * The Ecosystem view: plugins and repositories in the form of the CNCF landscape. A band per
 * question, a titled frame per category, a tile per thing, the important ones larger. A plugin or
 * a repository nobody sorted yet still has a tile, in the category of the rest.
 */
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import type { Text } from "../../../../../docs/map/src/types";
import type { NodeIndex, Tone, ViewData } from "./types";

const t = (zh: string, en: string): Text => ({ zh, en });

export interface Category {
  id: string;
  title: Text;
  /** Tiles in a row. A band is as wide as the categories of one of its rows together. */
  columns: number;
  /** Ids, in reading order. */
  holds: string[];
}

export interface Band {
  id: string;
  /** The place the whole band is. */
  place: string;
  title: Text;
  tone: Tone;
  columns: number;
  categories: Category[];
}

const plugins = (...names: string[]) => names.map((name) => `extensions/plugins/${name}`);
const repositories = (...names: string[]) => names.map((name) => `repositories/${name}`);

/** What a plugin may carry, on one line above the landscape. */
export const ANATOMY_PLACE = "extensions/anatomy";
export const ANATOMY = [
  "extensions/anatomy/skills",
  "extensions/anatomy/hooks",
  "extensions/anatomy/mcp-servers",
  "extensions/anatomy/workbenches",
  "extensions/anatomy/server-modules",
];
export const ANATOMY_TITLE = t("一个插件里可以有", "A plugin may carry");

/** The package registries: no place of the map is them. */
const NPM = "ecosystem:npm";

const BANDS: Band[] = [
  {
    id: "plugins",
    place: "extensions/plugins",
    title: t("内置插件", "Built-in plugins"),
    tone: "extension",
    columns: 9,
    categories: [
      {
        id: "methods",
        title: t("做事方法", "Ways of working"),
        columns: 6,
        holds: plugins(
          "goal",
          "plan",
          "agent-development",
          "software-development",
          "agent-company",
          "data-analysis",
          "model-development",
          "trace-lookup",
        ),
      },
      {
        id: "abilities",
        title: t("动手的能力", "New abilities"),
        columns: 3,
        holds: plugins("browser-automation", "computer-use", "multimodal-tools"),
      },
      {
        id: "apps",
        title: t("应用和页面", "Apps and pages"),
        columns: 5,
        holds: plugins(
          "rsi-workbench",
          "task-manager",
          "storage",
          "backup",
          "use-bento-slides",
          "penguin-support",
        ),
      },
      {
        id: "sandboxes",
        title: t("沙箱", "Sandboxes"),
        columns: 2,
        holds: plugins("sandbox-bwrap", "sandbox-seatbelt", "sandbox-wsl", "sandbox-dsh"),
      },
      {
        id: "rest",
        title: t("其他", "Others"),
        columns: 2,
        holds: plugins("agent-state-gix", "agent-state-gitcl", "penguin-testing-electron"),
      },
    ],
  },
  {
    id: "delivery",
    place: "extensions/delivery",
    title: t("怎样装上", "Getting one"),
    tone: "extension",
    columns: 9,
    categories: [
      {
        id: "sources",
        title: t("从哪里下载", "Where it comes from"),
        columns: 5,
        holds: [
          "extensions/delivery/index",
          NPM,
          "extensions/delivery/mirrors",
          "extensions/delivery/offline",
        ],
      },
      {
        id: "homes",
        title: t("装到哪里", "Where it goes"),
        columns: 4,
        holds: ["extensions/delivery/on-the-server", "extensions/delivery/on-the-agent"],
      },
    ],
  },
  {
    id: "repositories",
    place: "repositories",
    title: t("公开仓库", "Repositories"),
    tone: "outside",
    columns: 6,
    categories: [
      {
        id: "core",
        title: t("核心", "Core"),
        columns: 6,
        holds: repositories(
          "penguin-harness",
          "model-message-stream-protocol",
          "penguin-harness-plugins",
          "penguin-harness-apps",
          "penguin-harness-rsi-platform",
          "penguin-harness-benchmark",
          "penguin-harness-community",
        ),
      },
      { id: "others", title: t("周边与研究", "Side projects and research"), columns: 6, holds: [] },
    ],
  },
];

/** The places that have no artwork of their own. */
export const TILE_ICONS: Readonly<Record<string, IconName>> = {
  "extensions/anatomy/skills": "bookOpen",
  "extensions/anatomy/hooks": "fishHook",
  "extensions/anatomy/mcp-servers": "plug",
  "extensions/anatomy/workbenches": "appWindow",
  "extensions/anatomy/server-modules": "blocks",
  "extensions/delivery/index": "layoutList",
  "extensions/plugins/backup": "archive",
  [NPM]: "cube",
  "extensions/delivery/mirrors": "copy",
  "extensions/delivery/offline": "plugLifted",
  "extensions/delivery/on-the-server": "server",
  "extensions/delivery/on-the-agent": "robot",
  "repositories/model-message-stream-protocol": "arrowUpDown",
  "repositories/penguin-harness": "house",
  "repositories/penguin-harness-plugins": "puzzle",
  "repositories/penguin-harness-apps": "tiles",
  "repositories/penguin-harness-rsi-platform": "trophy",
  "repositories/penguin-harness-benchmark": "target",
  "repositories/penguin-harness-community": "users",
};

/** Names for a tile, where the place's own is too long for one. */
export const TILE_TITLES: Readonly<Record<string, Text>> = {
  "extensions/plugins/agent-state-gix": t("内置版本记录", "Built-in history"),
  "extensions/plugins/agent-state-gitcl": t("Git 版本记录", "Git history"),
  "extensions/plugins/penguin-testing-electron": t("桌面端测试", "Desktop testing"),
};

const ITEMS: ViewData["items"] = {
  npm: {
    title: t("npm 与 GitHub", "npm and GitHub"),
    line: t("安装包本身放在这里。", "Where the packages themselves are kept."),
    more: t(
      "索引只告诉你有哪些插件，安装包从 npm 或 GitHub 下载。没有收录的插件，也可以直接填 npm 名字安装。\n\n每个内置插件都发布到 npm，名字以 `@penguinharness/` 开头。",
      "The index only says which plugins exist; the package is downloaded from npm or GitHub. A plugin that is not listed can be installed by its npm name.\n\nEvery built-in plugin is published to npm under a name that starts with `@penguinharness/`.",
    ),
    code: [
      {
        path: "library/plugin/src/install.ts",
        role: t("下载并放好", "Downloads it and puts it in place"),
      },
    ],
    places: ["extensions/delivery/index", "rules/release/npm"],
  },
};

export function landscape(nodes: NodeIndex): Band[] {
  const named = new Set(BANDS.flatMap((band) => band.categories.flatMap(({ holds }) => holds)));
  const rest = (kind: "plugin" | "repository") =>
    [...nodes.values()]
      .filter((node) => node.kind === kind && !named.has(node.id))
      .map(({ id }) => id);
  const unsorted: Record<string, string[]> = { rest: rest("plugin"), others: rest("repository") };
  return BANDS.map((band) => ({
    ...band,
    categories: band.categories.map((category) => ({
      ...category,
      holds: [...category.holds, ...(unsorted[category.id] ?? [])].filter(
        (id) => id.includes(":") || nodes.has(id),
      ),
    })),
  }));
}

const HOME_REPOSITORY = "repositories/penguin-harness";
const DELIVERY = BANDS.find(({ id }) => id === "delivery")!.categories.flatMap(
  ({ holds }) => holds,
);

export const ecosystem: ViewData = {
  places: (nodes) => [
    ANATOMY_PLACE,
    ...ANATOMY,
    ...landscape(nodes).flatMap(({ place, categories }) => [
      place,
      ...categories.flatMap(({ holds }) => holds).filter((id) => nodes.has(id)),
    ]),
    "extensions/more-plugins",
    "repositories/others",
  ],
  items: ITEMS,
  /** The repository a plugin lives in, and what lives in one; installing is one way in steps. */
  near(id, nodes, index) {
    if (DELIVERY.includes(id)) return DELIVERY;
    const inRepository = [...nodes.values()].filter(
      ({ kind, source }) => kind === "plugin" && source !== undefined,
    );
    const linked = (index?.edges ?? [])
      .filter(({ from, to }) => (from === id || to === id) && from.startsWith("repositories/"))
      .flatMap(({ from, to }) => [from, to]);
    if (id === HOME_REPOSITORY) return [...linked, ...inRepository.map((node) => node.id)];
    return inRepository.some((node) => node.id === id) ? [HOME_REPOSITORY] : linked;
  },
};
