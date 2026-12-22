import type { MapNodeInput, Text } from "../src/types";

/** Libraries: the domain code under the abilities, drawn in its real layers. */

const t = (zh: string, en: string): Text => ({ zh, en });

const library = (name: string, title: Text, line: Text, more?: Text): MapNodeInput => ({
  id: `libraries/${name}`,
  parent: "libraries",
  source: `library:${name}`,
  title,
  line,
  weight: 2,
  ...(more ? { more } : {}),
});

export const nodes: MapNodeInput[] = [
  {
    id: "libraries",
    parent: null,
    kind: "region",
    title: t("库", "Libraries"),
    line: t(
      "一个领域一个库，接口、页面和命令放在一起。",
      "One library per domain, with its routes, pages and commands together.",
    ),
    more: t(
      "想改一项能力，先找到它的库。服务器和 Web App 只负责把这些库装配起来。\n\n分层不是画出来的，而是从运行时的引用关系算出来的：下层的代码不会调用上层。只共用类型或界面的引用不计入分层。",
      "To change an ability, start from its library. The server and the Web App put the libraries together.\n\nThe layers are computed from what the running code uses, not drawn by hand: a lower one never calls an upper one. Libraries that only share types or interface pieces are not counted.",
    ),
    status: "shipped",
    weight: 1,
    stat: { label: t("个库", "libraries"), from: "count:libraries" },
  },
  library(
    "platform",
    t("platform", "platform"),
    t("把各领域合起来，让 Task 跑起来。", "Brings the domains together and runs the Tasks."),
    t(
      "SessionManager 和定时任务的调度器都在这里。它站在所有领域库之上，领域库不会反过来引用它。",
      "Home of the SessionManager and the scheduler. It sits above every domain library, and none of them refers back to it.",
    ),
  ),
  library(
    "session",
    t("session", "session"),
    t(
      "对话的创建、列表、审批和聊天页面。",
      "Creating, listing and approving Sessions, and the chat page.",
    ),
  ),
  library(
    "agent",
    t("agent", "agent"),
    t("Agent 的设置、记忆、导出和快照。", "An Agent's settings, memory, export and snapshots."),
  ),
  library(
    "project",
    t("project", "project"),
    t(
      "Project、成员、模型表和旧数据迁移。",
      "Projects, members, the model table and data migrations.",
    ),
  ),
  library(
    "model",
    t("model", "model"),
    t(
      "预置模型目录、账号授权和模型选择器。",
      "The model catalog, provider sign-in and the model pickers.",
    ),
  ),
  library(
    "plugin",
    t("plugin", "plugin"),
    t("插件的目录、下载、校验和加载。", "Listing, downloading, checking and loading plugins."),
  ),
  library(
    "workbench",
    t("workbench", "workbench"),
    t(
      "工作台的编译与版本，以及应用中心。",
      "Building and versioning workbenches, and the App Center.",
    ),
  ),
  library(
    "workspace",
    t("workspace", "workspace"),
    t("Workspace 的选择、文件面板和草稿。", "Picking a Workspace, the Files panel and drafts."),
  ),
  library(
    "trace",
    t("trace", "trace"),
    t("读取、索引和展示 Trace。", "Reads, indexes and shows Traces."),
  ),
  library(
    "machine",
    t("machine", "machine"),
    t("SSH 连接、远程安装和请求转发。", "SSH links, remote install and forwarded requests."),
  ),
  library(
    "messaging",
    t("messaging", "messaging"),
    t("各个聊天软件的连接器和转发。", "A connector for each chat app, and the relay to a Session."),
  ),
  library(
    "organization",
    t("organization", "organization"),
    t("公司模式：岗位、工单、频道和预算。", "Company mode: roles, tickets, channels and budgets."),
  ),
  library(
    "observability",
    t("observability", "observability"),
    t("用量、费用和错误记录。", "Usage, cost and recorded errors."),
  ),
  library(
    "terminal",
    t("terminal", "terminal"),
    t("终端进程和它们的画面。", "Terminal processes and their screens."),
  ),
  library(
    "sandbox",
    t("sandbox", "sandbox"),
    t("为每条命令挑选合适的沙箱后端。", "Picks the sandbox backend that fits each command."),
  ),
  library(
    "agent-api",
    t("agent-api", "agent-api"),
    t(
      "对外接口的开关、密钥和并发上限。",
      "The outside API of an Agent: its switch, keys and limits.",
    ),
  ),
  library(
    "auth",
    t("auth", "auth"),
    t("账号、登录和管理员页面。", "Accounts, sign-in and the admin's pages."),
  ),
  library(
    "setting",
    t("setting", "setting"),
    t("设置页、主题、语言和快捷键。", "The Settings pages, themes, languages and shortcuts."),
  ),
  library(
    "http",
    t("http", "http"),
    t(
      "所有接口共用的校验、错误格式和连接。",
      "Checks, error answers and sockets every route shares.",
    ),
  ),
  library(
    "db",
    t("db", "db"),
    t("SQLite 的表结构和升级步骤。", "The SQLite tables and the steps that upgrade them."),
  ),
  library(
    "scope",
    t("scope", "scope"),
    t("这台服务器是谁，数据归在谁名下。", "Which server this is, and whose data is whose."),
  ),
  library(
    "docs",
    t("docs", "docs"),
    t(
      "把文档放到本机，Agent 不联网也能查。",
      "Puts the docs on disk so an Agent can read them offline.",
    ),
  ),
  library(
    "cli",
    t("cli", "cli"),
    t("命令行共用的连接和输出方式。", "How every command connects and prints."),
  ),
  library(
    "toolchain",
    t("toolchain", "toolchain"),
    t(
      "penguin-kit：构建插件、生成接口说明。",
      "penguin-kit: builds plugins and generates reference pages.",
    ),
  ),
];
