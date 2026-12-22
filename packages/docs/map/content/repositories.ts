import type { MapEdge, MapNodeInput, Text } from "../src/types";

/** Repositories: the public ones, and what each holds. */

const t = (zh: string, en: string): Text => ({ zh, en });

const repository = (
  name: string,
  line: Text,
  weight: 1 | 2 | 3,
  more?: Text,
  parent = "repositories",
): MapNodeInput => ({
  id: `repositories/${name.toLowerCase()}`,
  parent,
  kind: "repository",
  title: t(name, name),
  line,
  status: "shipped",
  weight,
  ...(more ? { more } : {}),
  links: [
    {
      label: t("在 GitHub 上打开", "Open on GitHub"),
      href: `https://github.com/Prism-Shadow/${name}`,
    },
  ],
});

const other = (name: string, line: Text) =>
  repository(name, line, 3, undefined, "repositories/others");

export const nodes: MapNodeInput[] = [
  {
    id: "repositories",
    parent: null,
    kind: "region",
    title: t("仓库", "Repositories"),
    line: t(
      "公开的代码都在哪里，各放什么。",
      "Where the public code lives, and what each part holds.",
    ),
    status: "shipped",
    weight: 1,
    stat: { label: t("个仓库", "repositories"), from: "count:repositories" },
  },
  repository(
    "penguin-harness",
    t(
      "产品本身：引擎、服务、界面和内置插件。",
      "The product: engine, server, interface, built-in plugins.",
    ),
    1,
    t(
      "想参与开发，从这里开始。这张地图也是从它的代码生成的，每次发布官网时更新。",
      "The place to start if you want to contribute. This map is generated from its code and renewed whenever the site is published.",
    ),
  ),
  repository(
    "model-message-stream-protocol",
    t("MMSP：用一种格式调用多家模型。", "MMSP: call many providers' models in one format."),
    1,
    t(
      "有 TypeScript 和 Python 两个版本，可以单独使用。PenguinHarness 的每一次模型请求都经过它。",
      "In TypeScript and Python, and usable by itself. Every model request PenguinHarness makes goes through it.",
    ),
  ),
  repository(
    "penguin-harness-plugins",
    t(
      "插件索引，想上架插件就在这里提交。",
      "The plugin index. Submit a plugin here to have it listed.",
    ),
    1,
    t(
      "每次提交都会自动检查：元数据是否属实，校验值是否一致，包能不能加载，许可证是否允许。",
      "Each submission is checked automatically: its metadata, its checksum, whether the package loads, and whether its license is allowed.",
    ),
  ),
  repository(
    "penguin-harness-apps",
    t("应用中心里可选安装的应用。", "The optional apps you can add to the App Center."),
    1,
    t(
      "背单词、拼豆、角色聊天等应用都在这里，一个应用一个插件，适合拿来当例子。",
      "Vocabulary practice, bead patterns, character chat and more, one plugin per app. Good examples to start from.",
    ),
  ),
  repository(
    "penguin-harness-rsi-platform",
    t(
      "自进化工作台，和各种自我改进的算法。",
      "The Self-Evolution Workbench and the methods it can run.",
    ),
    1,
    t(
      "每种算法是一个独立的插件，用同一套题目和分数比较。",
      "Each method is a plugin of its own, and all are compared on the same tasks and scores.",
    ),
  ),
  repository(
    "penguin-harness-benchmark",
    t(
      "评测题库的安装包和实验记录。",
      "Benchmarks packaged for PenguinHarness, and the experiments.",
    ),
    2,
  ),
  repository(
    "penguin-harness-community",
    t("社区网站：活动、任务板和 RFC。", "The community site: events, a task board and RFCs."),
    2,
  ),
  {
    id: "repositories/others",
    parent: "repositories",
    kind: "group",
    title: t("其他公开仓库", "Other public repositories"),
    line: t("评测、研究和周边项目。", "Benchmarks, research and side projects."),
    status: "shipped",
    weight: 2,
  },
  other(
    "penguin-harness-languages",
    t("代码高亮插件，一种语言一个。", "Syntax highlighting, one plugin per language."),
  ),
  other("penguin-harness-pet", t("桌宠插件。", "Desktop pet plugins.")),
  other(
    "penguin-harness-autobench",
    t("自动出评测题的插件。", "A plugin that writes benchmarks by itself."),
  ),
  other(
    "penguin-harness-leaderboard",
    t("评测成绩的展示网页。", "A page that shows benchmark results."),
  ),
  other(
    "universal-evolution-protocol",
    t(
      "跨 Harness 评测和改进 Agent 的协议。",
      "A protocol to score and improve Agents across harnesses.",
    ),
  ),
  other(
    "GDPevo",
    t(
      "用真实业务任务衡量自我进化的评测集。",
      "A benchmark of self-evolution on real business tasks.",
    ),
  ),
  other("awesome-rsi", t("自我改进方向的论文索引。", "An index of papers on self-improvement.")),
  other(
    "artspec",
    t("RFC 与 changelog 的写作和检查工具。", "Tools for writing and checking RFCs and changelogs."),
  ),
  other(
    "penguin-harness-llm-dev",
    t(
      "微调小模型来分流题目的完整例子。",
      "A worked example: a small model tuned to route questions.",
    ),
  ),
  other(
    "travel-agent",
    t(
      "在真实网站上订行程的 Agent，付款前停下。",
      "A travel Agent that books on real websites and stops before paying.",
    ),
  ),
];

export const edges: MapEdge[] = [
  { from: "repositories/penguin-harness", to: "engine/core", kind: "ships" },
  { from: "repositories/model-message-stream-protocol", to: "engine/mmsp", kind: "ships" },
  { from: "repositories/penguin-harness-plugins", to: "extensions/delivery/index", kind: "ships" },
  {
    from: "repositories/penguin-harness-apps",
    to: "capabilities/plugins/app-center",
    kind: "ships",
  },
  {
    from: "repositories/penguin-harness-rsi-platform",
    to: "extensions/plugins/rsi-workbench",
    kind: "ships",
  },
];
