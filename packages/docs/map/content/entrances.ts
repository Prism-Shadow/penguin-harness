import type { CodeRef, MapEdge, MapNodeInput, Text } from "../src/types";

/** Ways in: every one of them talks to the same server and the same data. */

const t = (zh: string, en: string): Text => ({ zh, en });

const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

type Rest = Partial<Extract<MapNodeInput, { source?: undefined }>>;

const entrance = (id: string, title: Text, line: Text, rest: Rest): MapNodeInput => ({
  id: `entrances/${id}`,
  parent: "entrances",
  kind: "entrance",
  title,
  line,
  status: "shipped",
  weight: 1,
  ...rest,
});

/** What the tree writes behind each command. */
const NOTES: Record<string, Text> = {
  run: t("做一个 Task，打印结果", "does one Task, prints the result"),
  chat: t("在终端里对话", "chats in the terminal"),
  session: t("查看、续发和改名对话", "lists, reads, continues Sessions"),
  agent: t("创建、导出、导入 Agent", "creates, exports, imports Agents"),
  project: t("列出 Project", "lists Projects"),
  config: t("改模型、密钥和语言", "edits models, secrets, language"),
  plugin: t("构建、安装和链接插件", "builds, installs, links plugins"),
  schedule: t("增删和修改定时任务", "adds, changes, removes schedules"),
  cost: t("查看用量与费用", "shows usage and cost"),
  browser: t("操作网页", "operates web pages"),
  tools: t("图片、语音、视频、搜索", "images, speech, video, search"),
  computer: t("操作桌面应用", "operates desktop apps"),
  server: t("启动服务，不打开页面", "starts the server without a page"),
  web: t("启动服务并打开页面", "starts the server, opens the page"),
  org: t("公司模式", "Company mode"),
  storage: t("查看和清理磁盘占用", "shows disk use, cleans up"),
  backup: t("备份与恢复", "backs up and restores"),
  exec: t("运行插件自带的命令", "runs commands of plugins"),
  kit: t("开发与预览工作台", "runs a standalone workbench"),
  auth: t("登录服务器", "signs in to a server"),
  update: t("更新到新版本", "installs a new version"),
  version: t("打印正在运行的版本", "prints the running version"),
};

/** Starting, signing in and updating: needed whatever you use. */
const BASE = ["server", "web", "auth", "update", "version"];

/** Its title is the command itself, read from the code. */
const command = (name: string, line: Text, weight: 2 | 3 = 2): MapNodeInput => ({
  id: `entrances/cli/${name}`,
  parent: "entrances/cli",
  source: `command:${name}`,
  note: NOTES[name],
  line,
  weight,
  ...(BASE.includes(name) && { base: true as const }),
});

const doc = (page: string, zh: string, en: string) => ({
  label: t(zh, en),
  href: `/docs/${page}/`,
});

export const nodes: MapNodeInput[] = [
  {
    id: "entrances",
    parent: null,
    kind: "region",
    title: t("入口", "Ways in"),
    line: t(
      "换个入口，看到的还是同一份对话和数据。",
      "Different doors to the same conversations and the same data.",
    ),
    status: "shipped",
    weight: 1,
    stat: { label: t("个入口", "ways in"), from: "count:entrances" },
  },
  entrance(
    "desktop",
    t("桌面端", "Desktop"),
    t("自带服务和浏览器，装好就能用。", "Brings its own server and browser; install it and start."),
    {
      more: t(
        "它和 CLI 默认使用同一个数据目录。如果这个目录已经有服务在运行，桌面端会直接连上去，不会再启动第二个。",
        "It shares its data folder with the CLI by default. If a server already runs on that folder, the app connects to it instead of starting a second one.",
      ),
      code: [
        at(
          "packages/desktop/src/server-choice.ts",
          "决定连接还是启动服务",
          "Decides whether to connect or to start a server",
        ),
        at("packages/desktop/src/builtin-browser.ts", "内置浏览器", "The built-in browser"),
      ],
      links: [doc("quickstart-desktop", "桌面端上手", "Desktop quickstart")],
    },
  ),
  entrance(
    "web",
    t("Web", "Web"),
    t("一台服务器，团队各自登录使用。", "One server, and each teammate signs in from a browser."),
    {
      more: t(
        "账号由管理员创建，没有自助注册。服务默认只在本机可见，要给别人用，需要自己放到 HTTPS 后面。",
        "An admin creates the accounts; nobody can sign up alone. The server answers its own machine only, until you open it up; do that behind HTTPS.",
      ),
      code: [
        at("packages/web/src", "页面外壳与导航", "The page frame and its navigation"),
        at("packages/server/src/index.ts", "启动服务", "Starts the server"),
      ],
      links: [
        doc("web-app", "Web App 指南", "Web App guide"),
        doc("quickstart-docker", "用 Docker 部署", "Deploy with Docker"),
      ],
    },
  ),
  entrance(
    "cli",
    t("CLI", "CLI"),
    t("人和 Agent 都用的 penguin 命令。", "The penguin command, used by people and by Agents."),
    {
      more: t(
        "CLI 是服务器的客户端：没有服务在运行时，它会在后台启动一个。Agent 在 shell 里运行同样的命令，创建对话、装插件、设定时任务都不需要专门的工具。",
        "The CLI is a client of the server and starts one in the background when none is running. An Agent runs the same commands from its shell, so it needs no special tool to open a chat, add a plugin or set a schedule.",
      ),
      code: [
        at("packages/cli/src/commands", "CLI 自己的命令", "The CLI's own commands"),
        at(
          "packages/server/src/services/cli-shim.ts",
          "让 Agent 的 shell 找到同一个版本",
          "Gives an Agent's shell this same version",
        ),
      ],
      links: [doc("cli", "CLI 参考", "CLI reference")],
    },
  ),
  command(
    "run",
    t("运行一个 Task，打印结果后退出。", "Runs one Task, prints the result and exits."),
  ),
  command("chat", t("在终端里多轮对话。", "Holds a conversation in the terminal.")),
  command(
    "session",
    t("查看、续发和改名已有的对话。", "Lists, reads, continues and renames Sessions."),
  ),
  command(
    "agent",
    t(
      "创建、导出、导入 Agent，管理它的插件和 API。",
      "Creates and moves Agents, and manages their plugins and API.",
    ),
  ),
  command("project", t("列出你能使用的 Project。", "Lists the Projects you can use.")),
  command(
    "config",
    t(
      "不经过服务器，直接修改模型和密钥。",
      "Edits models and secrets in the files, without a server.",
    ),
  ),
  command(
    "plugin",
    t("构建、安装、链接和移除插件。", "Builds, installs, links and removes plugins."),
  ),
  command("schedule", t("增删和修改定时任务。", "Adds, changes and removes scheduled tasks.")),
  command(
    "cost",
    t("按 Agent、模型和时间查看用量。", "Shows usage by Agent, by model and over time."),
  ),
  command(
    "browser",
    t(
      "读网页、点击、输入，操作你登录好的网站。",
      "Reads, clicks and types on pages, in your signed-in accounts.",
    ),
  ),
  command("tools", t("画图、语音、视频和联网搜索。", "Images, speech, video and web search.")),
  command("computer", t("查看和操作桌面应用。", "Looks at and operates desktop apps.")),
  command(
    "server",
    t(
      "启动服务，不打开页面；也管状态和停止。",
      "Starts the server without a page; also its status and stop.",
    ),
    3,
  ),
  command(
    "web",
    t("启动服务，并在浏览器里打开页面。", "Starts the server and opens the page in your browser."),
    3,
  ),
  command(
    "org",
    t("公司模式：组织、工单和频道。", "Company mode: organizations, tickets and channels."),
    3,
  ),
  command(
    "storage",
    t("查看磁盘占用，清理能重新生成的内容。", "Shows disk use and cleans what can be made again."),
    3,
  ),
  command("backup", t("备份与恢复。", "Backs up and restores."), 3),
  command(
    "exec",
    t("列出并运行插件自带的命令。", "Lists and runs the commands that plugins bring."),
    3,
  ),
  command(
    "kit",
    t("在独立目录运行工作台预览。", "Runs a standalone workbench preview from a directory."),
    3,
  ),
  command(
    "auth",
    t("登录服务器，查看登录状态。", "Signs in to a server and shows who you are."),
    3,
  ),
  command("update", t("检查并安装新版本。", "Checks for a new version and installs it."), 3),
  command("version", t("打印正在运行的版本。", "Prints the version that is running."), 3),
  entrance(
    "messaging",
    t("聊天软件", "Messaging"),
    t(
      "在飞书、Telegram、QQ 或微信里接着聊。",
      "Carry a conversation on in Feishu, Telegram, QQ or WeChat.",
    ),
    {
      code: [at("library/messaging/src", "连接器与转发", "The connectors and the relay")],
      links: [doc("remote-control", "远程控制", "Remote control")],
    },
  ),
  entrance(
    "api",
    t("Agent API 与 SDK", "Agent API and SDK"),
    t("把 Agent 接进你自己的程序。", "Put an Agent inside a program of your own."),
    {
      more: t(
        "两条路：通过 HTTP 调用服务器上的一个 Agent，或者用 SDK 在自己的进程里运行引擎。\n\nAgent API 逐个 Agent 开启，用密钥访问。Agent 不能替自己打开它。",
        "Two routes. Call one Agent on a server over HTTP, or run the engine in your own process with the SDK.\n\nThe Agent API is turned on one Agent at a time and takes a key. An Agent cannot turn it on for itself.",
      ),
      code: [
        at(
          "library/agent-api/src/agent-api.ts",
          "Agent API 的设置",
          "The settings of the Agent API",
        ),
        at(
          "packages/amsp/src/client.ts",
          "没有依赖的客户端，Node 和浏览器通用",
          "A client with no dependencies, for Node and browsers",
        ),
        at("packages/core/src/agent.ts", "SDK 的入口", "Where the SDK starts", "createAgent"),
      ],
      facts: [
        { label: t("HTTP 接口", "HTTP routes"), from: "route:/api/amsp/v1" },
        {
          label: t("默认并发运行数", "Runs at once by default"),
          from: "value:library/agent-api/src/agent-api.ts#DEFAULT_API_CONCURRENT_RUNS",
        },
      ],
      links: [
        doc("agent-api", "Agent API", "Agent API"),
        doc("quickstart-sdk", "SDK 上手", "SDK quickstart"),
      ],
    },
  ),
];

export const edges: MapEdge[] = [
  { from: "entrances/desktop", to: "capabilities/chat", kind: "serves" },
  { from: "entrances/web", to: "capabilities/chat", kind: "serves" },
  { from: "entrances/cli", to: "capabilities/chat", kind: "serves" },
  { from: "entrances/messaging", to: "capabilities/world", kind: "serves" },
  { from: "entrances/api", to: "capabilities/session", kind: "serves" },
];
