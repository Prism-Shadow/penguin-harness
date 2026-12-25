/**
 * A hand-made atlas over all eight regions, for building and testing the map page without reading
 * the repository. It shows every shape the page meets, and is not a source of facts: the numbers
 * and the sentences are examples.
 */
import type { Atlas, MapNode, NodeKind, Text } from "./types";

const t = (zh: string, en: string): Text => ({ zh, en });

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

const count = (value: number, zh: string, en: string) => ({
  label: t(zh, en),
  value: t(String(value), String(value)),
});

const CAPABILITY_GROUPS: [string, Text, Text, [string, Text, Text][]][] = [
  [
    "work",
    t("对话与协作", "Work with Agents"),
    t("从一条消息到一件做完的事。", "From a message to a finished piece of work."),
    [
      [
        "chat",
        t("Chat", "Chat"),
        t("和 Agent 对话，边看边改方向。", "Talk to an Agent and steer it as it works."),
      ],
      [
        "session",
        t("Session", "Session"),
        t("每段对话都可暂停、续上、分叉。", "Pause, resume or fork any conversation."),
      ],
      [
        "project",
        t("Project", "Project"),
        t("把一件事的 Agent 和配置放在一起。", "Keep one effort's Agents and settings together."),
      ],
      [
        "agent",
        t("Agent", "Agent"),
        t("每个 Agent 有自己的状态和工具。", "Every Agent has its own state and tools."),
      ],
    ],
  ],
  [
    "build",
    t("资源与扩展", "Equip"),
    t("Agent 用什么模型、什么插件、在哪里跑。", "Which model, which plugins, which machine."),
    [
      [
        "workspace",
        t("Workspace", "Workspace"),
        t("Agent 读写文件的地方。", "Where an Agent reads and writes files."),
      ],
      [
        "model",
        t("模型库", "Models"),
        t("接入并挑选任意厂商的模型。", "Connect and pick models from any provider."),
      ],
      [
        "plugins",
        t("插件市场", "Plugins"),
        t("安装别人做好的能力，或发布自己的。", "Install abilities others built, or publish."),
      ],
      [
        "machines",
        t("远程机器", "Machines"),
        t("把 Session 放到另一台机器上跑。", "Run a Session on another machine."),
      ],
    ],
  ],
  [
    "watch",
    t("观察与控制", "Watch and control"),
    t("花了多少、占了多少、正在做什么。", "What it costs, what it uses, what it is doing."),
    [
      [
        "cost",
        t("成本中心", "Cost"),
        t("按模型和 Agent 看花费。", "See spending by model and by Agent."),
      ],
      [
        "resources",
        t("任务管理器", "Resources"),
        t("看 CPU、内存和正在跑的进程。", "See CPU, memory and running processes."),
      ],
      [
        "terminal",
        t("Terminal", "Terminal"),
        t("在浏览器里打开真正的终端。", "A real terminal in the browser."),
      ],
      [
        "browser",
        t("Browser", "Browser"),
        t("Agent 操作网页，你随时接管。", "The Agent drives web pages; take over any time."),
      ],
    ],
  ],
  [
    "reach",
    t("自动与连接", "Automate and connect"),
    t("到点自己跑，在聊天软件里也能用。", "Runs on time, and answers where you already chat."),
    [
      [
        "trigger",
        t("定时任务", "Trigger"),
        t("到点或按事件启动一个任务。", "Start a task on a schedule or an event."),
      ],
      [
        "world",
        t("消息渠道", "World"),
        t("在飞书、微信等软件里找到 Agent。", "Reach your Agent from chat apps."),
      ],
      [
        "file-browser",
        t("文件浏览", "File Browser"),
        t("不离开页面查看和编辑文件。", "View and edit files without leaving the page."),
      ],
      [
        "a2ui",
        t("A2UI", "A2UI"),
        t(
          "Agent 用界面回答，而不只是文字。",
          "The Agent answers with an interface, not only text.",
        ),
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
  ),
  node(
    "scenarios/rsi",
    "scenario",
    t("自我改进的 Agent", "Agents that improve themselves"),
    t("在领域任务上越用越好。", "Gets better at a domain by working in it."),
  ),
  node(
    "scenarios/plugin-app",
    "scenario",
    t("一句话做插件应用", "An app from one sentence"),
    t("构建、调优并发布到市场。", "Build it, tune it, publish it."),
  ),
  node(
    "scenarios/browser-operations",
    "scenario",
    t("无人值守的网页操作", "Hands-off web operations"),
    t("重复的网页工作交给 Agent。", "Leave repetitive web work to an Agent."),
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
  node(
    "entrances/cli/agent",
    "command",
    t("penguin agent", "penguin agent"),
    t("创建、配置和导出 Agent。", "Create, configure and export Agents."),
    {
      weight: 2,
      source: "command:agent",
    },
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

  node(
    "capabilities",
    "region",
    t("能力", "Capabilities"),
    t("它能做的十六件事。", "The sixteen things it can do."),
    {
      stat: count(16, "能力", "capabilities"),
    },
  ),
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
    { weight: 2, short: t("排队", "Queue") },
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
      stat: count(2, "仓库", "repositories"),
    },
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
  journeys: [
    {
      id: "app-from-a-sentence",
      title: t("一句话做出一个应用", "An app from one sentence"),
      line: t("从一句话到市场上的插件。", "From a sentence to a plugin in the market."),
      steps: [
        {
          node: "entrances/web",
          do: t("打开 Web 界面。", "Open the web app."),
          see: t("一个空的输入框。", "An empty message box."),
        },
        {
          node: "capabilities/chat",
          do: t("说出想要的应用。", "Say which app you want."),
          see: t("Agent 开始写代码。", "The Agent starts writing code."),
        },
        {
          node: "capabilities/chat/steering",
          do: t("提一个修改意见。", "Ask for a change."),
          see: t("应用当场更新。", "The app updates in place."),
        },
        {
          node: "capabilities/plugins",
          do: t("发布到市场。", "Publish it to the market."),
          see: t("别人可以安装它。", "Others can install it."),
        },
      ],
    },
  ],
  trees: [],
  wires: [],
  guide: [],
  budgets: [
    { key: "libraries", limit: 24, value: 24, reason: "example" },
    { key: "packages", limit: 16, value: 16, reason: "example" },
    { key: "commands", limit: 40, value: 38, reason: "example" },
    { key: "dependencies", limit: 120, value: 120, reason: "example" },
  ],
};
