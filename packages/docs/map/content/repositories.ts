import type { RepositoryGroup, RepositoryGuide } from "../src/repository";
import type { MapEdge, MapNodeInput, Text } from "../src/types";
import { setupPrompt } from "./setup-prompt";

/**
 * Repositories: the public ones that belong to PenguinHarness, and how to start in each. The build
 * has no network, so names, folders and Skills of other repositories are checked by hand:
 * `pnpm --filter @prismshadow/penguin-docs map:check-repositories`.
 */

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
    "penguin-harness-im-connector",
    t(
      "连接聊天软件和 GitHub 的插件，开发中。",
      "A plugin for chat software and GitHub, in development.",
    ),
  ),
  other(
    "penguin-remote-client",
    t(
      "从别的设备访问本机 PenguinHarness 的客户端。",
      "The client that reaches your PenguinHarness from other devices.",
    ),
  ),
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
    to: "capabilities/app-center",
    kind: "ships",
  },
  {
    from: "repositories/penguin-harness-rsi-platform",
    to: "extensions/plugins/rsi-workbench",
    kind: "ships",
  },
];

/** Every repository above, by purpose. */
export const repositoryGroups: RepositoryGroup[] = [
  {
    id: "product",
    title: t("产品", "Product"),
    repositories: ["repositories/penguin-harness", "repositories/penguin-remote-client"],
  },
  {
    id: "extensions",
    title: t("插件和应用", "Plugins and apps"),
    repositories: [
      "repositories/penguin-harness-plugins",
      "repositories/penguin-harness-apps",
      "repositories/penguin-harness-languages",
      "repositories/penguin-harness-pet",
      "repositories/penguin-harness-im-connector",
      "repositories/penguin-harness-llm-dev",
      "repositories/travel-agent",
    ],
  },
  {
    id: "protocols",
    title: t("协议", "Protocols"),
    repositories: [
      "repositories/model-message-stream-protocol",
      "repositories/universal-evolution-protocol",
    ],
  },
  {
    id: "evaluation",
    title: t("评测和自进化", "Evaluation and self-evolution"),
    repositories: [
      "repositories/penguin-harness-rsi-platform",
      "repositories/penguin-harness-benchmark",
      "repositories/penguin-harness-autobench",
      "repositories/penguin-harness-leaderboard",
      "repositories/gdpevo",
      "repositories/awesome-rsi",
    ],
  },
  {
    id: "community",
    title: t("社区和写作规范", "Community and writing"),
    repositories: ["repositories/penguin-harness-community", "repositories/artspec"],
  },
];

const guide = (
  name: string,
  { start, ...rest }: Omit<RepositoryGuide, "id" | "github" | "prompt"> & { start: Text },
): RepositoryGuide => ({
  id: `repositories/${name.toLowerCase()}`,
  github: `Prism-Shadow/${name}`,
  ...rest,
  prompt: t(
    `我想为 PenguinHarness 的一个仓库做贡献。请在当前文件夹里克隆 https://github.com/Prism-Shadow/${name} ，让它成为子文件夹 ${name}。\n\n${start.zh}\n\n没有我的同意，不要提交、推送或开 PR。缺系统软件时，先问我再装。`,
    `I want to contribute to one of PenguinHarness's repositories. Clone https://github.com/Prism-Shadow/${name}, as a subfolder ${name} of the current folder.\n\n${start.en}\n\nDo not commit, push or open a pull request without my consent. If system software is missing, ask me before you install it.`,
  ),
});

/** The core repositories, in the order they are drawn. */
export const repositoryGuides: RepositoryGuide[] = [
  {
    id: "repositories/penguin-harness",
    github: "Prism-Shadow/penguin-harness",
    folders: [
      {
        path: "packages/",
        note: t("引擎、服务、界面、CLI 和官网", "Engine, server, interface, CLI, sites"),
      },
      {
        path: "library/",
        note: t("各项功能的实现，一个领域一个包", "The features, one package per domain"),
      },
      { path: "plugins/", note: t("内置插件", "Built-in plugins") },
      { path: "rfcs/", note: t("设计决定", "Design decisions") },
    ],
    accepts: t(
      "修复和新功能，内置插件，文档，设计提案。",
      "Fixes and features, built-in plugins, docs, design proposals.",
    ),
    reaches: t(
      "随版本发布：桌面安装包、npm 包和 Docker 镜像。",
      "With a release: desktop installers, npm packages and the Docker image.",
    ),
    via: "libraries/folders/github",
    skills: [
      {
        name: "penguin-harness-setup",
        path: ".agents/skills/penguin-harness-setup",
        note: t("从克隆到能运行、能测试", "From a clone to running and tested"),
      },
      {
        name: "penguin-harness-dev",
        path: ".agents/skills/penguin-harness-dev",
        note: t("每次改动都读：结构、检查、怎样提交", "For every change: layout, checks, shipping"),
      },
      {
        name: "penguin-harness-frontend",
        path: ".agents/skills/penguin-harness-frontend",
        note: t("改界面时", "When you change the interface"),
      },
      {
        name: "penguin-harness-manual-test",
        path: ".agents/skills/penguin-harness-manual-test",
        note: t("启动起来亲手试", "To start it and try a change by hand"),
      },
      {
        name: "penguin-harness-writing",
        path: ".agents/skills/penguin-harness-writing",
        note: t("写文档、文章和 PR 时", "For docs, posts and pull requests"),
      },
      {
        name: "artspec-changelog",
        path: ".agents/skills/artspec-changelog",
        note: t("记下这次改了什么", "To record what changed"),
      },
    ],
    docs: [
      { path: ".github/CONTRIBUTING.md", note: t("贡献指南，有中文版", "The contributing guide") },
    ],
    prompt: setupPrompt,
  },
  guide("penguin-harness-plugins", {
    folders: [
      { path: "index/", note: t("每个插件每个版本一条记录", "One entry per plugin and version") },
      {
        path: "docs/",
        note: t("记录怎么写，允许哪些许可证", "How an entry is written, which licenses"),
      },
      { path: "skills/", note: t("提交插件的 Skill", "The Skill for submitting") },
    ],
    accepts: t(
      "一次提交一条记录，指向你已经发布的插件包。",
      "One entry per pull request, for a plugin package you have published.",
    ),
    reaches: t(
      "合并后进入插件索引，出现在每个人的插件市场里。",
      "Merged entries go into the plugin index and show in everybody's plugin market.",
    ),
    via: "extensions/delivery/index",
    skills: [
      {
        name: "penguin-plugin-index",
        path: "skills/penguin-plugin-index",
        note: t("一步步提交、更新或撤回插件", "Submit, update or withdraw a plugin, step by step"),
      },
    ],
    docs: [{ path: "CONTRIBUTING.md", note: t("完整规则", "All the rules") }],
    start: t(
      `先读 CONTRIBUTING.md 和 skills/penguin-plugin-index/SKILL.md，再用 pnpm install --frozen-lockfile 装依赖，用 pnpm validate 确认现有记录都通过。\n\n然后问我要上架哪个插件、包发布在哪里（npm 或 GitHub Release）、分类和负责人写谁，按 Skill 生成一条记录并跑完它的检查，给我看结果。包还没发布的话，告诉我还差什么。`,
      `Read CONTRIBUTING.md and skills/penguin-plugin-index/SKILL.md, install with pnpm install --frozen-lockfile, and run pnpm validate to see that the existing entries pass.\n\nThen ask me which plugin to list, where its package is published (npm or a GitHub release), and which categories and owners to name. Write the one entry the way the Skill says, run its checks and show me the result. If the package is not published yet, tell me what is missing.`,
    ),
  }),
  guide("penguin-harness-apps", {
    folders: [
      { path: "plugins/", note: t("一个应用或插件一个文件夹", "One folder per app or plugin") },
      { path: "arcade/", note: t("几个游戏的源码和构建", "Sources and builds of some games") },
      { path: "scripts/", note: t("打包和检查", "Packing and checks") },
    ],
    accepts: t(
      "应用中心里可选安装的应用，也收只带 Skill 的插件。",
      "Optional apps for the App Center, and plugins that carry only Skills.",
    ),
    reaches: t(
      "从这里发布安装包，登记到插件索引后，就能在插件市场里安装。",
      "Released from here as packages, then listed in the plugin index for everybody to install.",
    ),
    via: "extensions/delivery/index",
    skills: [
      {
        name: "penguin-harness-apps-dev",
        path: ".agents/skills/penguin-harness-apps-dev",
        note: t("新建或修改应用，检查，打包", "Add or change an app, check it, pack it"),
      },
    ],
    docs: [{ path: "README.md", note: t("应用列表和发布方式", "The list of apps, and releasing") }],
    start: t(
      `先读 .agents/skills/penguin-harness-apps-dev/SKILL.md，按它装依赖，并在不改任何东西的情况下跑通它的检查。\n\n然后问我想新做一个应用，还是改进现有的某一个。新应用先用一两句话跟我确认它做什么，再按 Skill 做出来、跑完检查、打成包，告诉我怎样在自己的 PenguinHarness 里试用。`,
      `Read .agents/skills/penguin-harness-apps-dev/SKILL.md, install as it says, and run its checks on the untouched repository.\n\nThen ask me whether I want a new app or a better version of one that exists. For a new one, confirm in a sentence or two what it does. Build it the way the Skill says, run the checks, pack it, and tell me how to try it in my own PenguinHarness.`,
    ),
  }),
  guide("model-message-stream-protocol", {
    folders: [
      { path: "src_ts/", note: t("TypeScript 版", "The TypeScript library") },
      { path: "src_py/", note: t("Python 版", "The Python library") },
      { path: "design/rfcs/", note: t("协议规范", "The specification") },
    ],
    accepts: t(
      "新模型、新的模型服务和协议修正，两种语言一起改。",
      "New models and providers, and fixes to the protocol, always in both languages.",
    ),
    reaches: t(
      "发布到 npm 和 PyPI；PenguinHarness 升级依赖后用上。",
      "Published to npm and PyPI. PenguinHarness gets it when it moves to the new version.",
    ),
    via: "engine/mmsp",
    skills: [
      {
        name: "mmsp-dev",
        path: ".agents/skills/mmsp-dev",
        note: t("接入新模型的固定流程", "The fixed way to add a model"),
      },
    ],
    docs: [
      {
        path: ".github/CONTRIBUTING.md",
        note: t("两种语言的环境搭建", "Setup for both languages"),
      },
    ],
    start: t(
      `先读 AGENTS.md、.github/CONTRIBUTING.md 和 .agents/skills/mmsp-dev/SKILL.md。按贡献指南装好 src_py 和 src_ts 的依赖，跑通两边不需要模型密钥的检查：src_py 里 make lint，src_ts 里 npm run lint 和 npm run build。需要密钥的测试先不要跑。\n\n然后问我想接入哪个模型或修什么。要用真实接口时，先告诉我需要哪个环境变量、大概花多少钱，等我同意；不要让密钥出现在输出里。`,
      `Read AGENTS.md, .github/CONTRIBUTING.md and .agents/skills/mmsp-dev/SKILL.md. Install src_py and src_ts as the contributing guide says, and run the checks that need no model key: make lint in src_py, npm run lint and npm run build in src_ts. Leave the tests that need a key for later.\n\nThen ask me which model to add or what to fix. Before you use a real API, tell me which environment variable it needs and roughly what it costs, and wait for my consent. Never let a key show in the output.`,
    ),
  }),
  guide("penguin-harness-rsi-platform", {
    folders: [
      {
        path: "workbenches/",
        note: t("自进化工作台的服务端和页面", "The workbench: its handler and page"),
      },
      { path: "plugins/", note: t("每种算法一个工具包", "One toolkit per method") },
      {
        path: "skills/",
        note: t("出题和评测的 Skill", "The Skills that design and run Benchmarks"),
      },
    ],
    accepts: t(
      "工作台的改进，算法的修复和新算法。",
      "Improvements to the workbench, fixes to the methods, new methods.",
    ),
    reaches: t(
      "工作台随 PenguinHarness 内置；算法经插件索引安装。",
      "The workbench ships inside PenguinHarness. Methods are installed through the plugin index.",
    ),
    via: "extensions/plugins/rsi-workbench",
    skills: [
      {
        name: "penguin-harness-rsi-dev",
        path: ".agents/skills/penguin-harness-rsi-dev",
        note: t("改工作台或算法，检查，打包", "Change the workbench or a method, check, pack"),
      },
    ],
    docs: [
      {
        path: "docs/format.md",
        note: t("Benchmark 和计分的文件格式", "The Benchmark and score files"),
      },
      {
        path: "workflow/algorithm.zh.md",
        note: t("算法的收录标准", "What a method has to show to be accepted"),
        github: "Prism-Shadow/penguin-harness-community",
      },
    ],
    start: t(
      `先读 .agents/skills/penguin-harness-rsi-dev/SKILL.md，按它装依赖，并在不改任何东西的情况下跑通它的检查。\n\n然后问我想改工作台、修一个算法，还是新加一个算法。新算法要先告诉我收录标准（penguin-harness-community 仓库的 workflow/algorithm.zh.md），以及验证它需要花的模型费用，等我同意再跑。`,
      `Read .agents/skills/penguin-harness-rsi-dev/SKILL.md, install as it says, and run its checks on the untouched repository.\n\nThen ask me whether I want to change the workbench, fix a method or add one. For a new method, first tell me what it has to show to be accepted (workflow/algorithm.md in the penguin-harness-community repository) and what the model calls to prove it would cost, and wait for my consent.`,
    ),
  }),
  guide("penguin-harness-benchmark", {
    folders: [
      { path: "packages/", note: t("可以导入的 Benchmark", "Benchmarks ready to import") },
      { path: "experiments/", note: t("实验记录", "Records of experiments") },
      { path: "leaderboards/", note: t("排行榜怎么画", "What each leaderboard shows") },
    ],
    accepts: t(
      "新的 Benchmark，和可以复现的评测结果。",
      "New Benchmarks, and results others can reproduce.",
    ),
    reaches: t(
      "出现在官网的 Benchmark 和排行榜页，也能导入自进化工作台。",
      "Shown on this site's Benchmarks and leaderboards, and importable into the workbench.",
    ),
    via: "extensions/plugins/rsi-workbench",
    skills: [
      {
        name: "benchmark-design",
        path: "skills/benchmark-design",
        note: t("设计、校准和导入 Benchmark", "Design, calibrate and import a Benchmark"),
        github: "Prism-Shadow/penguin-harness-rsi-platform",
      },
    ],
    docs: [
      {
        path: "README.md",
        note: t("怎样运行和记录一次评测", "How to run and record an evaluation"),
      },
      {
        path: "workflow/benchmark.zh.md",
        note: t("提交步骤和收录标准", "How to submit, and what is accepted"),
        github: "Prism-Shadow/penguin-harness-community",
      },
    ],
    start: t(
      `这个仓库很大，克隆时就加上 --filter=blob:none --sparse，再用 git sparse-checkout set packages/penguinharness-benchmark-sec-a leaderboards 取一个例子。\n\n先读 README.md，再读 https://github.com/Prism-Shadow/penguin-harness-community 的 workflow/benchmark.zh.md（提交新题）和 workflow/evaluation.zh.md（提交结果），以及它们指向的 RFC。对照例子，用几句话告诉我一个 Benchmark 由哪些文件组成。\n\n然后问我想提交新的 Benchmark，还是一次评测的结果。评测会花模型费用，先估算给我看，等我同意再跑。`,
      `The repository is large: give the clone --filter=blob:none --sparse, then fetch one example with git sparse-checkout set packages/penguinharness-benchmark-sec-a leaderboards.\n\nRead README.md, then workflow/benchmark.md (new Benchmarks) and workflow/evaluation.md (results) in https://github.com/Prism-Shadow/penguin-harness-community, and the RFCs they point to. With the example open, tell me in a few sentences which files a Benchmark is made of.\n\nThen ask me whether I want to submit a new Benchmark or the results of an evaluation. Evaluations cost model calls: show me an estimate first and wait for my consent.`,
    ),
  }),
  guide("penguin-harness-community", {
    folders: [
      { path: "workflow/", note: t("每类贡献怎么做", "How each kind of contribution works") },
      { path: "rfcs/", note: t("社区的规范", "The community's specifications") },
      { path: "site/", note: t("网站源码", "The website") },
    ],
    accepts: t(
      "规范、贡献指南、路线图和网站的改进。",
      "Specifications, guides, the roadmap and the site.",
    ),
    reaches: t("合并后更新社区网站。", "Merged changes update the community site."),
    skills: [
      {
        name: "artspec-rfcs",
        path: ".agents/skills/artspec-rfcs",
        note: t("写或修改规范", "Write or revise a specification"),
      },
    ],
    docs: [
      {
        path: "CONTRIBUTING.md",
        note: t("网站和规范怎么改", "How to change the site and the RFCs"),
      },
      {
        path: "workflow/README.zh.md",
        note: t("五类贡献各去哪个仓库", "Which repository takes what"),
      },
    ],
    start: t(
      `先读 CONTRIBUTING.md 和 workflow/README.zh.md。在 site/ 里运行 npm ci、npm test 和 npm run build，确认网站能构建。\n\n然后问我想改网站、写规范，还是认领任务板上的任务；写规范前先读 .agents/skills/artspec-rfcs/SKILL.md。`,
      `Read CONTRIBUTING.md and workflow/README.md. In site/, run npm ci, npm test and npm run build to see that the website builds.\n\nThen ask me whether I want to change the site, write a specification or take a task from the task board. Before writing a specification, read .agents/skills/artspec-rfcs/SKILL.md.`,
    ),
  }),
];
