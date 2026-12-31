/**
 * A hand-made atlas over all eight regions, for building and testing the map page without reading
 * the repository. It shows every shape the page meets, and is not a source of facts: the numbers
 * and the sentences are examples.
 */
import { buildChecklist } from "./checklist";
import { fixtureData, fixtureFootprints, fixtureLines } from "./fixture-footprints";
import { fixtureLegends, fixtureReach } from "./fixture-legends";
import type { Atlas, MapNode, Measure, NodeKind, Text } from "./types";

const t = (zh: string, en: string): Text => ({ zh, en });

const HERE = "penguin-harness";
/** What belongs in each repository, and the word on its arrow to or from this one. */
const REPOSITORIES: Record<string, { accepts: Text[]; from?: Text; to?: Text }> = {
  [HERE]: {
    accepts: [
      t("引擎与界面", "Engine and interface"),
      t("内置插件", "Built-in plugins"),
      t("文档", "Docs"),
    ],
  },
  "penguin-harness-plugins": {
    accepts: [t("插件上架的记录", "Entries of listed plugins")],
    to: t("供插件市场读取", "read by the market"),
  },
  "penguin-harness-rsi-platform": {
    accepts: [t("自进化工作台", "Self-Evolution Workbench"), t("进化算法", "Methods")],
    to: t("以插件安装", "installed as plugins"),
  },
  "penguin-harness-apps": {
    accepts: [t("可选的应用", "Optional apps")],
    to: t("以插件安装", "installed as plugins"),
  },
  "penguin-harness-community": {
    accepts: [t("活动与任务板", "Events and tasks")],
    from: t("链接到", "links to"),
  },
  "penguin-harness-benchmark": {
    accepts: [t("评测题库", "Benchmarks"), t("实验记录", "Experiments")],
    to: t("提供榜单", "gives the leaderboards"),
  },
  "model-message-stream-protocol": {
    accepts: [t("调用模型的协议", "The model protocol")],
    to: t("供引擎调用模型", "calls the models"),
  },
};

function node(
  id: string,
  kind: NodeKind,
  title: Text,
  line: Text,
  rest: Partial<MapNode> = {},
): MapNode {
  const cut = id.lastIndexOf("/");
  return {
    id,
    parent: cut < 0 ? null : id.slice(0, cut),
    kind,
    title,
    line,
    status: "shipped",
    weight: 1,
    ...rest,
  };
}

const step = (zh: string, en: string, seenZh: string, seenEn: string) => ({
  do: t(zh, en),
  see: t(seenZh, seenEn),
});

/** Runs of a scenario of three steps that differ only in how far they came. */
const measure = (
  version: string,
  date: string,
  worked: number[],
  usd: number,
  seconds: number,
): Measure => ({
  version,
  date,
  quality: worked.reduce((sum, steps) => sum + steps, 0) / (3 * worked.length),
  usd,
  seconds,
  of: 3,
  runs: worked.map((steps) => ({ steps, usd, seconds })),
});

const count = (value: number, zh: string, en: string) => ({
  label: t(zh, en),
  value: t(String(value), String(value)),
});

const CAPABILITY_GROUPS: [string, Text, Text, [string, Text, Text][]][] = [
  [
    "manage",
    t("管理", "Manage"),
    t("东西放在哪里，由谁来做。", "Where things are, and who does the work."),
    [
      ["machines", t("远程机器", "Machines"), t("让另一台电脑来干活", "Work on another computer")],
      [
        "project",
        t("Project", "Project"),
        t("一件事的 Agent 和配置", "One effort's Agents and settings"),
      ],
      ["agent", t("Agent", "Agent"), t("各有专长的 AI 助手", "AI helpers, each with a skill")],
      [
        "workspace",
        t("Workspace", "Workspace"),
        t("AI 读写文件的文件夹", "The folder the AI works in"),
      ],
      [
        "session",
        t("Session", "Session"),
        t("随时能接着聊的对话记录", "Chats you can pick up again"),
      ],
    ],
  ],
  [
    "talk",
    t("对话", "Conversation"),
    t("你怎样把事情交给 AI。", "How you hand work to an AI."),
    [
      ["chat", t("Chat", "Chat"), t("说一句话，AI 就动手做", "Say it, and the AI does it")],
      ["a2ui", t("A2UI", "A2UI"), t("用界面回答，而不只是文字", "Answers with an interface")],
    ],
  ],
  [
    "builtin",
    t("Agent 能力", "Agent abilities"),
    t("每个 Agent 自带的能力。", "What every Agent comes with."),
    [
      ["mcp", t("MCP", "MCP"), t("接入外部工具服务", "External tool servers")],
      ["skill", t("Skill", "Skills"), t("按需加载的操作指南", "Guides loaded on demand")],
      ["sandbox", t("沙箱", "Sandbox"), t("限制命令的访问范围", "Limits on commands")],
      ["memory", t("记忆", "Memory"), t("跨会话保留的信息", "Kept across chats")],
      ["vault", t("Vault", "Vault"), t("保管密钥", "Keeps secrets")],
      ["agent-api", t("Agent API", "Agent API"), t("通过 HTTP 调用 Agent", "Agents over HTTP")],
      ["trigger", t("定时任务", "Trigger"), t("按计划自动执行", "Runs on a schedule")],
    ],
  ],
  [
    "tools",
    t("工具", "Tools"),
    t("能搜，也能看、画、说。", "It can search, see, draw and speak."),
    [
      ["search", t("搜索", "Search"), t("带来源的答案", "Answers with sources")],
      ["multimodal", t("多模态", "Multimodal"), t("看图、画图、说话", "Images, video, speech")],
    ],
  ],
  [
    "extensions",
    t("插件", "Plugins"),
    t("模型、应用、花费，和对话旁的工具。", "Models, apps, costs, and tools beside a chat."),
    [
      [
        "model",
        t("模型库", "Models"),
        t("接入并挑选任意厂商的模型", "Pick models from any provider"),
      ],
      ["plugins", t("插件市场", "Plugins"), t("安装别人做好的能力", "Install what others built")],
      [
        "app-center",
        t("应用中心", "App Center"),
        t("打开插件带来的应用", "Open the apps of your plugins"),
      ],
      ["cost", t("成本中心", "Cost"), t("按模型和 Agent 看花费", "Spending by model and Agent")],
      [
        "resources",
        t("任务管理器", "Resources"),
        t("看 CPU、内存和进程", "CPU, memory and processes"),
      ],
      ["backup", t("备份", "Backup"), t("导出与恢复数据", "Save and restore data")],
      [
        "file-browser",
        t("文件浏览", "File Browser"),
        t("类似 VS Code 的编辑器", "An editor like VS Code"),
      ],
      ["terminal", t("Terminal", "Terminal"), t("网页里的真终端", "A real terminal in the page")],
      ["browser", t("Browser", "Browser"), t("AI 操作网页，你随时接管", "The AI drives web pages")],
      [
        "world",
        t("消息渠道", "World"),
        t("在飞书、微信里找到 Agent", "Reach an Agent from chat apps"),
      ],
    ],
  ],
];

const nodes: MapNode[] = [
  node(
    "scenarios",
    "region",
    t("场景", "Scenarios"),
    t("人们拿它做什么。", "What people use it for."),
    {
      stat: count(4, "场景", "scenarios"),
    },
  ),
  node(
    "scenarios/robots",
    "scenario",
    t("多模态机器人", "Multimodal robots"),
    t("看得见、听得懂，在群里回话。", "Sees, hears and answers in a group chat."),
    {
      walk: {
        steps: [
          step(
            "打开「应用中心」，点「远程控制」，连上测试群。",
            "Open the App Center, click Remote control, and connect the test group.",
            "连接显示「已连接」。",
            "The connection says Connected.",
          ),
          step(
            "在群里发一张照片，写上「照着画一张夜晚的」。",
            "Send a photo to the group and write: draw the same place at night.",
            "Agent 回一张新图。",
            "The Agent answers with a new picture.",
          ),
          step(
            "回到 PenguinHarness，在左侧点开这段对话。",
            "Back in PenguinHarness, open the conversation on the left.",
            "照片和新图都在。",
            "The photo and the new picture are both there.",
          ),
        ],
        cleanUp: t("删掉这段对话。", "Delete the conversation."),
        route: ["capabilities/world", "capabilities/chat", "capabilities/multimodal"],
        test: "packages/docs/map/test/fixture.test.ts",
        measured: [
          measure("0.2.22", "2026-12-08", [2, 3, 2], 0.19, 140),
          measure("0.2.23", "2026-12-16", [3, 3, 2], 0.16, 121),
          measure("next", "2026-12-22", [3, 3, 3], 0.12, 95),
        ],
      },
    },
  ),
  node(
    "scenarios/rsi",
    "scenario",
    t("自我改进的 Agent", "Agents that improve themselves"),
    t("在领域任务上越用越好。", "Gets better at a domain by working in it."),
    {
      walk: {
        steps: [
          step(
            "打开「自进化工作台」，点「导入评测集」。",
            "Open the Self-Evolution Workbench and click Import benchmark.",
            "列表里多了一套题。",
            "The list has one more benchmark.",
          ),
          step(
            "点「开始」，等它跑完。",
            "Click Start and wait until it is done.",
            "显示第一次的分数。",
            "The first score is shown.",
          ),
          step(
            "点「改进」，再跑一次。",
            "Click Improve and run it again.",
            "两次分数并排显示。",
            "Both scores stand side by side.",
          ),
        ],
        cleanUp: t("删掉这段对话。", "Delete the conversation."),
        route: ["capabilities/agent", "capabilities/chat", "capabilities/cost"],
        test: "packages/docs/map/test/fixture.test.ts",
        measured: [measure("next", "2026-12-22", [3, 3, 3], 0.05, 60)],
      },
    },
  ),
  node(
    "scenarios/plugin-app",
    "scenario",
    t("一句话做插件应用", "An app from one sentence"),
    t("构建、调优并发布到市场。", "Build it, tune it, publish it."),
    {
      walk: {
        steps: [
          step(
            "点「新建对话」，说出要做的事，点「发送」。",
            "Click New chat, say what to do, and click Send.",
            "Agent 开始干活。",
            "The Agent starts to work.",
          ),
          step(
            "等它做完。",
            "Wait until it is done.",
            "它说做好了，并给出结果。",
            "It says so and gives the result.",
          ),
          step("点开结果。", "Open the result.", "内容和要求的一样。", "It is what was asked for."),
        ],
        cleanUp: t("删掉这段对话。", "Delete the conversation."),
        route: ["capabilities/chat"],
        test: "packages/docs/map/test/fixture.test.ts",
      },
    },
  ),
  node(
    "scenarios/browser-operations",
    "scenario",
    t("无人值守的网页操作", "Hands-off web operations"),
    t("重复的网页工作交给 Agent。", "Leave repetitive web work to an Agent."),
    {
      walk: {
        steps: [
          step(
            "点「新建对话」，说出要做的事，点「发送」。",
            "Click New chat, say what to do, and click Send.",
            "Agent 开始干活。",
            "The Agent starts to work.",
          ),
          step(
            "等它做完。",
            "Wait until it is done.",
            "它说做好了，并给出结果。",
            "It says so and gives the result.",
          ),
          step("点开结果。", "Open the result.", "内容和要求的一样。", "It is what was asked for."),
        ],
        cleanUp: t("删掉这段对话。", "Delete the conversation."),
        route: ["capabilities/chat"],
        test: "packages/docs/map/test/fixture.test.ts",
      },
    },
  ),

  node(
    "entrances",
    "region",
    t("入口", "Ways in"),
    t("从哪里开始用。", "Where you start using it."),
    {
      stat: count(5, "入口", "ways in"),
    },
  ),
  node(
    "entrances/desktop",
    "entrance",
    t("桌面端", "Desktop"),
    t("安装即用，数据留在本机。", "Install and go; data stays on your machine."),
  ),
  node(
    "entrances/web",
    "entrance",
    t("Web", "Web"),
    t("浏览器里的同一套界面。", "The same interface in a browser."),
  ),
  node(
    "entrances/cli",
    "entrance",
    t("CLI", "CLI"),
    t("在终端里完成同样的事。", "The same work from a terminal."),
  ),
  ...fixtureLegends
    .find(({ id }) => id === "cli")!
    .entries.map(({ id, name }) =>
      node(
        id,
        "command",
        t(`penguin ${name}`, `penguin ${name}`),
        t("这条命令做的事。", "What this command does."),
        { weight: 2, source: `command:${name}` },
      ),
    ),
  node(
    "entrances/messaging",
    "entrance",
    t("消息软件", "Messaging"),
    t("在常用的聊天软件里使用。", "Use it from the chat app you have."),
  ),
  node(
    "entrances/api",
    "entrance",
    t("Agent API 与 SDK", "Agent API and SDK"),
    t("从自己的程序里调用 Agent。", "Call an Agent from your own program."),
  ),

  node("capabilities", "region", t("能力", "Capabilities"), t("它能做的事。", "What it can do."), {
    stat: count(26, "能力", "capabilities"),
  }),
  ...CAPABILITY_GROUPS.flatMap(([group, title, line, items]) => [
    node(`capabilities/${group}`, "group", title, line),
    ...items.map(([id, itemTitle, itemLine]) =>
      node(`capabilities/${id}`, "capability", itemTitle, itemLine, {
        parent: `capabilities/${group}`,
      }),
    ),
  ]),
  node(
    "capabilities/chat/steering",
    "part",
    t("中途插话", "Steering"),
    t("不停下来，也能告诉它换个方向。", "Redirect the work without stopping it."),
    { weight: 2 },
  ),
  node(
    "capabilities/chat/queue",
    "part",
    t("排队", "Queue"),
    t("先写好下一条，做完自动发送。", "Write the next message; it sends when ready."),
    { weight: 2 },
  ),
  node(
    "capabilities/chat/attachments",
    "part",
    t("附件", "Attachments"),
    t("把图片和文件放进消息。", "Put images and files in a message."),
    { weight: 2 },
  ),
  node(
    "capabilities/chat/voice",
    "part",
    t("语音通话", "Voice calls"),
    t("直接开口和 Agent 说话。", "Speak with an Agent directly."),
    { weight: 2, status: "planned" },
  ),
  node(
    "capabilities/a2ui/forms",
    "part",
    t("表单", "Forms"),
    t("Agent 请你填一张表，而不是打字。", "The Agent asks with a form, not a question."),
    { weight: 2, status: "experimental" },
  ),

  node(
    "libraries",
    "region",
    t("库", "Libraries"),
    t("能力背后的领域代码，分层放置。", "The domain code behind the abilities, in layers."),
    {
      stat: count(24, "库", "libraries"),
    },
  ),
  ...(
    [
      ["plugin", 0, t("插件的加载与合同。", "How a plugin is loaded, and its contract.")],
      ["scope", 0, t("谁能看到什么。", "Who can see what.")],
      ["http", 1, t("HTTP 路由挂载的地方。", "Where HTTP routes are mounted.")],
      ["cli", 1, t("CLI 命令挂载的地方。", "Where CLI commands are mounted.")],
      ["agent", 2, t("Agent 的创建和配置。", "Creating and configuring Agents.")],
      ["session", 3, t("Session 的运行和存取。", "Running and storing Sessions.")],
    ] as const
  ).map(([id, layer, line]) =>
    node(`libraries/${id}`, "library", t(id, id), line, {
      layer,
      weight: 2,
      source: `library:${id}`,
    }),
  ),

  node(
    "engine",
    "region",
    t("引擎", "Engine"),
    t("一个 Task 如何从消息走到 Trace。", "How a Task runs, from message to Trace."),
    {
      stat: count(16, "包", "packages"),
    },
  ),
  node(
    "engine/core",
    "package",
    t("core", "core"),
    t("Agent 循环、工具和上下文。", "The agent loop, its tools and its context."),
    { source: "package:core", layer: 2 },
  ),
  node(
    "engine/amsp",
    "package",
    t("AMSP", "AMSP"),
    t("Agent 消息流的协议。", "The protocol an agent's messages stream in."),
    { source: "package:amsp", layer: 0 },
  ),
  node(
    "engine/hot-update",
    "part",
    t("热更新", "Hot update"),
    t("换掉正在运行的代码，不中断对话。", "Replace running code without ending a chat."),
  ),
  node(
    "engine/state",
    "part",
    t("磁盘上的状态", "State on disk"),
    t("你的数据是一棵看得懂的目录树。", "Your data is a folder tree you can read."),
  ),

  node(
    "extensions",
    "region",
    t("扩展", "Extensions"),
    t("不改源码就能加能力。", "Add abilities without changing the source."),
    {
      stat: count(23, "插件", "plugins"),
    },
  ),
  node(
    "extensions/skills",
    "part",
    t("Skills", "Skills"),
    t("写给 Agent 的操作说明。", "Instructions written for an Agent."),
  ),
  node(
    "extensions/hooks",
    "part",
    t("Hooks", "Hooks"),
    t("在关键时刻插入自己的检查。", "Your own checks at the moments that matter."),
  ),
  node(
    "extensions/plugins",
    "group",
    t("内置插件", "Built-in plugins"),
    t("随产品一起发布的插件。", "The plugins that ship with the product."),
  ),
  node(
    "extensions/plugins/goal",
    "plugin",
    t("Goal", "Goal"),
    t("给 Agent 一个目标，直到达成。", "Give an Agent a goal and let it finish."),
    { weight: 2, source: "plugin:goal" },
  ),

  node(
    "rules",
    "region",
    t("规则", "Rules"),
    t("需要人知道的默认值和决定。", "Defaults and decisions a person must know."),
    {
      stat: count(8, "要点", "to know"),
    },
  ),
  node(
    "rules/max-output",
    "default",
    t("最大输出", "Max output"),
    t("一次回答最多写多长。", "How long one answer may get."),
    {
      facts: [
        {
          label: t("默认值", "Default"),
          value: t("128000 Token", "128000 tokens"),
          path: "packages/core/src/index.ts",
          line: 1,
        },
      ],
      more: t(
        "输出按 Token 计费，上限越高，单次回答可能越贵。\n\n在 Agent 设置里修改。",
        "Output is billed by the token, so a higher limit can make one answer cost more.\n\nChange it in the Agent's settings.",
      ),
    },
  ),
  node(
    "rules/principles",
    "group",
    t("原则", "Principles"),
    t("拿不准时按它决定。", "What decides when you are not sure."),
  ),
  node(
    "rules/principles/files-are-the-truth",
    "principle",
    t("文件为准", "Files are the truth"),
    t("决定运行的东西都写在文件里。", "What shapes a run is in files you can read."),
    { more: t("拿不准时，写进文件。", "When torn, write it into the file.") },
  ),
  node(
    "rules/principles/record-once",
    "principle",
    t("一件事只记一次", "Record a fact once"),
    t("已经写下的，不再存一遍。", "What is written down is not stored again."),
    { weight: 2, more: t("读得出来的不存。", "What can be read is not stored.") },
  ),
  node(
    "rules/versions",
    "standard",
    t("版本规范", "Versions"),
    t("每种文件如何标记版本。", "How each kind of file is versioned."),
  ),
  node(
    "rules/release",
    "stage",
    t("发布", "Release"),
    t("从合并到用户手里的每一步。", "Every step from merge to a user's machine."),
  ),
  node(
    "rules/docs-users",
    "doc",
    t("用户文档", "User docs"),
    t("给使用者和开发者看的文档。", "Docs for people who use it or build on it."),
  ),

  node(
    "repositories",
    "region",
    t("仓库", "Repositories"),
    t("公开的代码放在哪里。", "Where the public code lives."),
    {
      stat: count(7, "仓库", "repositories"),
    },
  ),
  ...Object.keys(REPOSITORIES)
    .filter((name) => name !== HERE)
    .map((name) =>
      node(
        `repositories/${name}`,
        "repository",
        t(name, name),
        t("这个仓库放什么。", "What this repository holds."),
        {
          links: [
            { label: t("GitHub", "GitHub"), href: `https://github.com/Prism-Shadow/${name}` },
          ],
        },
      ),
    ),
  node(
    "repositories/penguin-harness",
    "repository",
    t("penguin-harness", "penguin-harness"),
    t("主仓库：产品、插件和本网站。", "The main one: product, plugins and this site."),
    {
      links: [
        { label: t("GitHub", "GitHub"), href: "https://github.com/Prism-Shadow/penguin-harness" },
      ],
    },
  ),
];

const chat = nodes.find((item) => item.id === "capabilities/chat")!;
chat.more = t(
  "发出一条消息，Agent 会读文件、运行命令、调用工具，直到事情做完。每一步都能看到，也都能打断。\n\n需要它改主意时，不必停下来重来。",
  "Send a message and the Agent reads files, runs commands and calls tools until the work is done. You see every step and can interrupt any of them.\n\nChanging its mind does not mean starting over.",
);
chat.caution = t(
  "它会直接动手，不会先问你；可以改成先问。",
  "It acts without asking you first. You can change that.",
);
chat.begin = [
  t("点「新建对话」，选好文件夹和模型。", "Select New chat, then pick a folder and a model."),
  t("写下想做的事，按发送。", "Write what you want done and send it."),
];
chat.facts = [count(12, "HTTP 接口", "HTTP endpoints")];
chat.code = [
  {
    path: "library/session/src/index.ts",
    line: 1,
    role: t("运行一个 Session", "Runs a Session"),
  },
  { path: "packages/web/src", role: t("对话页面", "The chat page") },
];
chat.links = [
  { label: t("文档", "Docs"), href: "/docs/chat/" },
  { label: t("代码页", "Code pages"), href: "/map/code/modules/" },
];

const shipped = (id: string, zh: string, en: string, ...entries: string[]) => ({
  id,
  title: t(zh, en),
  entries,
});

export const fixtureAtlas: Atlas = {
  commit: "0000000000000000000000000000000000000000",
  date: "2026-12-22T00:00:00+08:00",
  version: "0.0.0",
  nodes,
  edges: [
    { from: "entrances/desktop", to: "capabilities/chat", kind: "serves" },
    { from: "entrances/web", to: "capabilities/chat", kind: "serves" },
    { from: "entrances/messaging", to: "capabilities/world", kind: "serves" },
    { from: "entrances/cli/agent", to: "capabilities/agent", kind: "serves" },
    { from: "capabilities/chat", to: "libraries/session", kind: "uses" },
    { from: "capabilities/agent", to: "libraries/agent", kind: "uses" },
    { from: "libraries/session", to: "libraries/agent", kind: "uses" },
    { from: "libraries/agent", to: "libraries/http", kind: "uses" },
    { from: "libraries/http", to: "libraries/plugin", kind: "uses" },
    { from: "libraries/cli", to: "libraries/plugin", kind: "uses" },
    { from: "libraries/session", to: "engine/core", kind: "uses" },
    { from: "engine/core", to: "engine/amsp", kind: "uses" },
    { from: "engine/core", to: "engine/state", kind: "uses" },
    { from: "extensions/plugins/goal", to: "capabilities/chat", kind: "serves" },
    { from: "repositories/penguin-harness", to: "extensions/plugins/goal", kind: "ships" },
  ],
  trees: [fixtureData],
  wires: [],
  footprints: fixtureFootprints,
  lines: fixtureLines,
  legends: fixtureLegends,
  reach: fixtureReach,
  elsewhere: {
    "capabilities/model": ["repositories/model-message-stream-protocol"],
    "capabilities/multimodal": ["repositories/model-message-stream-protocol"],
    "capabilities/app-center": ["repositories/penguin-harness-apps"],
  },
  checklist: buildChecklist(fixtureFootprints),
  downloads: [
    {
      id: "update",
      title: t("程序更新", "Program updates"),
      origin: t("GitHub", "GitHub"),
      mirror: "https://example.com/update#L1",
      fallback: "https://example.com/update#L2",
    },
    {
      id: "image",
      title: t("系统镜像", "System image"),
      origin: t("Ubuntu", "Ubuntu"),
      mirror: null,
      fallback: null,
    },
  ],
  shipped: {
    "default-agent": [
      shipped("a2ui", "A2UI 交互式回答", "A2UI Interactive Answers"),
      shipped("agent-company", "智能体公司", "Agent Company"),
      shipped(
        "agent-development",
        "智能体开发",
        "Agent Development",
        "extensions/plugins/agent-development",
      ),
      shipped(
        "browser-automation",
        "浏览器自动化",
        "Browser Automation",
        "extensions/plugins/browser-automation",
        "entrances/cli/browser",
      ),
      shipped("computer-use", "电脑操作", "Computer Use"),
      shipped("data-analysis", "数据分析", "Data Analysis"),
      shipped("default-rsi-toolkit", "默认自进化工具包", "Default RSI Toolkit"),
      shipped("goal", "目标模式", "Goal Mode", "extensions/plugins/goal"),
      shipped("model-development", "模型开发", "Model Development"),
      shipped(
        "multimodal-tools",
        "多模态工具",
        "Multimodal tools",
        "extensions/plugins/multimodal-tools",
        "entrances/cli/tools",
      ),
      shipped("plan", "计划模式", "Plan mode"),
      shipped("rsi-workbench", "自进化工作台", "Self-Evolution Workbench"),
      shipped("skill-porting", "外部插件移植", "External Plugin Porting"),
      shipped("software-development", "软件开发", "Software Development"),
      shipped("storage", "存储空间", "Storage"),
      shipped("task-manager", "任务管理器", "Task Manager", "extensions/plugins/task-manager"),
      shipped("trace-lookup", "Trace 查询", "Trace Lookup"),
      shipped("use-bento-slides", "Bento 幻灯片", "Bento Slides"),
    ],
    "system-agent": [
      shipped("model", "模型库", "Models", "libraries/model"),
      shipped("plugin", "插件市场", "Plugins", "libraries/plugin"),
      shipped("machine", "机器管理", "Machines", "libraries/machine"),
      shipped("observability", "成本中心", "Cost Center", "libraries/observability"),
      shipped("task-manager", "任务管理器", "Task Manager", "extensions/plugins/task-manager"),
    ],
    "support-agent": [
      shipped("penguin-support", "PenguinHarness 问答助手", "PenguinHarness Q&A Assistant"),
    ],
    "every-project": [
      shipped("agent-state-gix", "Agent State 的 gitoxide 引擎", "gitoxide for Agent State"),
      shipped("backup", "备份", "Backup"),
    ],
    "on-demand": [
      shipped("agent-state-gitcl", "Agent State Git 命令行", "Git CLI for Agent State"),
      shipped("continual-learning", "持续学习", "Continual Learning"),
      shipped("penguin-testing-electron", "Penguin Electron 测试", "Penguin Testing Electron"),
      shipped("sandbox-bwrap", "Linux 沙箱", "Linux Sandbox"),
      shipped("sandbox-dsh", "DSH 沙箱", "DSH Sandbox"),
      shipped("sandbox-seatbelt", "macOS 沙箱", "macOS Sandbox"),
      shipped("sandbox-wsl", "Windows 沙箱", "Windows Sandbox"),
      shipped("use-firecrawl", "Firecrawl 搜索", "Firecrawl Search"),
    ],
  },
  measurement: { model: "example-model" },
  repositories: {
    guides: Object.entries(REPOSITORIES).map(([name, { accepts }]) => ({
      id: `repositories/${name}`,
      github: `Prism-Shadow/${name}`,
      folders: [{ path: "docs/", note: t("文档", "Docs") }],
      accepts,
      reaches: t("随版本发布。", "With a release."),
      skills: [],
      docs: [{ path: "README.md", note: t("怎样开始", "How to start") }],
      prompt: t(`参与 ${name}。`, `Work on ${name}.`),
    })),
    relations: Object.entries(REPOSITORIES).flatMap(([name, { from, to }]) => [
      ...(to ? [{ from: `repositories/${name}`, to: `repositories/${HERE}`, label: to }] : []),
      ...(from ? [{ from: `repositories/${HERE}`, to: `repositories/${name}`, label: from }] : []),
    ]),
    setupPrompt: t("克隆仓库，安装依赖。", "Clone the repository and install it."),
  },
};
