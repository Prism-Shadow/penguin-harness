/**
 * What runs where, and who talks to whom: the ways in, your computer, and what lies outside it.
 * The flows are followed through the code of the server, the engine, the plugin library, the
 * machines and the messaging bridge; every flow names its places there.
 */
import type { CodeRef, Text } from "../../../../../docs/map/src/types";
import type { Tone, ViewData, ViewItem } from "./types";

const t = (zh: string, en: string): Text => ({ zh, en });

const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

/** A box: a place by its id, or an item of this view (`runtime:<own id>`). */
export interface Part {
  id: string;
  /** Another name than the place's own, where the picture needs one. */
  title?: Text;
  /** A few words under the name. */
  note?: Text;
}

export const CLIENTS: readonly Part[] = [
  {
    id: "entrances/web",
    title: t("浏览器", "Browser"),
    note: t("也可以在另一台电脑上", "Also on another computer"),
  },
  { id: "entrances/cli", note: t("penguin 命令", "The penguin command") },
  { id: "entrances/desktop" },
  {
    id: "entrances/api",
    title: t("你的程序", "Your program"),
    note: t("Agent API 与 SDK", "Agent API and SDK"),
  },
  { id: "entrances/messaging", title: t("聊天软件", "Chat app") },
];

export const SERVER: Part = {
  id: "engine/server",
  title: t("服务器", "Server"),
  note: t("对话都在里面运行", "The chats run in here"),
};

/** Inside the server's process: an Agent is a folder, a Session is that Agent at work. */
export const INSIDE: readonly Part[] = [
  { id: "capabilities/agent", note: t("要求、技能、记忆", "Instructions, skills, memory") },
  { id: "capabilities/session", note: t("引擎在这里循环", "The engine loops here") },
];

export const TOOLS: readonly Part[] = [
  { id: "engine/task/tools", title: t("命令与文件", "Commands and files") },
  { id: "capabilities/browser" },
  { id: "capabilities/workspace/sandbox", note: t("默认关闭", "Off by default") },
];

/** In rows of three: traces/ stands under the Session that writes it, plugins/ next to its source. */
export const DISK: readonly Part[] = [
  { id: "engine/disk/agent-state" },
  { id: "engine/disk/traces" },
  { id: "engine/disk/web-db" },
  { id: "engine/disk/app-data" },
  { id: "engine/disk/project-config" },
  { id: "extensions/delivery/on-the-server", title: t("plugins/", "plugins/") },
];

export const MODELS: Part = {
  id: "capabilities/model",
  title: t("模型服务", "Model services"),
  note: t("你选的供应商，或你自己的接口", "The provider you chose, or your own endpoint"),
};
export const REGISTRY: Part = {
  id: "runtime:registry",
  note: t("安装包从这里来", "Where the packages are"),
};
export const SOURCES: readonly Part[] = [
  { id: "extensions/delivery/index" },
  { id: "extensions/delivery/mirrors" },
  REGISTRY,
];
export const MACHINES: Part = {
  id: "capabilities/machines",
  note: t("运行同一个服务器", "Runs the same server"),
};
export const PLATFORMS: Part = {
  id: "capabilities/world/channels",
  title: t("聊天平台", "Chat platforms"),
  note: t("飞书、Telegram、QQ、微信", "Feishu, Telegram, QQ, WeChat"),
};

/** One step of a flow, as a line of the picture. */
export interface Line {
  from: string;
  to: string;
  /** What the line stands for, in order from 1; one step may take two lines. */
  step: number;
  /** Something goes both ways. */
  both?: boolean;
  /** Drawn only with its flow chosen: in the whole picture every client has one line. */
  quiet?: boolean;
}

export type FlowId = "send" | "install" | "remote" | "platform";

export interface Flow extends ViewItem {
  id: FlowId;
  tone: Tone;
  lines: readonly Line[];
  /** Boxes that take part without a line of their own. */
  also?: readonly string[];
}

const SERVER_ID = SERVER.id;

export const FLOWS: readonly Flow[] = [
  {
    id: "send",
    tone: "entrance",
    title: t("发一条消息", "Send a message"),
    line: t(
      "消息进服务器，模型请求出去，工具留在你的电脑上。",
      "The message goes in, model requests go out, the tools stay on your computer.",
    ),
    more: t(
      "1. 浏览器、桌面端、CLI 或你的程序把消息交给服务器。\n2. 服务器按 Agent 的设置启动 Task，引擎在这段对话里运行。\n3. 引擎从你的电脑直接请求模型。\n4. 模型要用工具时，工具在你的电脑上运行。\n5. 每一步都写进 traces/。\n\n回答沿原路实时送回。没有服务在运行时，桌面端和 CLI 会自己启动一个。",
      "1. The browser, the desktop app, the CLI or your program hands the message to the server.\n2. The server starts a Task with the Agent's settings: the engine runs in this chat.\n3. The engine calls the model straight from your computer.\n4. When the model asks for a tool, it runs on your computer.\n5. Every step is written to traces/.\n\nThe answer comes back live, the same way. If no server is running, the desktop app and the CLI start one themselves.",
    ),
    code: [
      at(
        "library/platform/src/session-manager.ts",
        "启动 Task",
        "Starts the Task",
        "SessionManager",
      ),
      at(
        "packages/core/src/engine/context-engine.ts",
        "请求模型、调用工具",
        "Calls the model and the tools",
        "ContextEngine",
      ),
      at(
        "library/cli/src/connection.ts",
        "CLI 连接或启动服务",
        "The CLI connects to a server or starts one",
      ),
    ],
    places: ["engine/task"],
    lines: [
      { from: "entrances/web", to: SERVER_ID, step: 1 },
      { from: "entrances/cli", to: SERVER_ID, step: 1, quiet: true },
      { from: "entrances/desktop", to: SERVER_ID, step: 1, quiet: true },
      { from: "entrances/api", to: SERVER_ID, step: 1 },
      { from: SERVER_ID, to: "capabilities/agent", step: 2 },
      { from: "capabilities/agent", to: "capabilities/session", step: 2 },
      { from: "capabilities/session", to: MODELS.id, step: 3, both: true },
      { from: "capabilities/session", to: "engine/task/tools", step: 4 },
      { from: "capabilities/session", to: "engine/disk/traces", step: 5 },
    ],
  },
  {
    id: "install",
    tone: "extension",
    title: t("安装一个插件", "Install a plugin"),
    line: t(
      "先查索引，再下载到服务器，最后装进 Agent。",
      "Look it up, download it to the server, then put it into an Agent.",
    ),
    more: t(
      "1. 管理员在插件市场点安装，或运行 `penguin plugin install`。\n2. 服务器从 npm 或 GitHub 下载；原站慢或连不上时换镜像。\n3. 核对无误后放进 plugins/。中途失败会恢复原样。\n\n服务器模块装好就生效，不用重启。Skill 和钩子要再选装到哪个 Agent，那里会得到自己的一份。内置插件已经在本机，不需要下载。",
      "1. An admin presses Install in the market, or runs `penguin plugin install`.\n2. The server downloads from npm or GitHub, and from a mirror when that is slow or out of reach.\n3. Once checked, the package goes to plugins/. If anything fails on the way, the old state comes back.\n\nServer modules work at once, without a restart. For Skills and hooks you then choose an Agent, which gets a copy of its own. Built-in plugins are already here and need no download.",
    ),
    code: [
      at(
        "library/plugin/src/routes/plugins-installed.ts",
        "接收安装请求",
        "Takes the request to install",
        "installedPluginRoutes",
      ),
      at(
        "library/plugin/src/install.ts",
        "下载、核对、放好",
        "Downloads, checks and places it",
        "pluginsPrefix",
      ),
      at(
        "library/plugin/src/install-transaction.ts",
        "失败时恢复原样",
        "Restores the old state on failure",
      ),
      at("library/plugin/src/mirror-settings.ts", "内置的镜像", "The built-in mirrors"),
    ],
    places: ["capabilities/plugins", "extensions/delivery", "extensions/delivery/on-the-agent"],
    lines: [
      { from: "entrances/web", to: SERVER_ID, step: 1, quiet: true },
      { from: "entrances/cli", to: SERVER_ID, step: 1 },
      { from: "entrances/desktop", to: SERVER_ID, step: 1, quiet: true },
      { from: SERVER_ID, to: REGISTRY.id, step: 2 },
      { from: REGISTRY.id, to: "extensions/delivery/on-the-server", step: 3 },
    ],
    also: ["extensions/delivery/index", "extensions/delivery/mirrors"],
  },
  {
    id: "remote",
    tone: "capability",
    title: t("在远程机器上运行", "Run on a remote machine"),
    line: t(
      "你的服务器通过 SSH 把请求转给那台机器上的服务器。",
      "Your server passes the request over SSH to the server on that machine.",
    ),
    more: t(
      "1. 管理员选好机器，像平时一样开始对话。\n2. 你的服务器通过 SSH 连接转发，那台机器不用开放端口。\n\n模型请求、工具和对话记录都在那台机器上，所以模型密钥也会送过去。断线时，仍能看到最近显示过的内容。",
      "1. An admin picks the machine and starts a chat as usual.\n2. Your server passes everything on through its SSH connection, so that machine opens no port.\n\nModel requests, tools and the record of the chat are all on that machine, which is why the model keys are sent there too. If the link drops, you can still read what you saw last.",
    ),
    code: [
      at(
        "library/machine/src/session-forward.ts",
        "找到对话所在的机器并转发",
        "Finds the machine that holds the chat and forwards",
        "SessionForward",
      ),
      at(
        "library/machine/src/models-sync.ts",
        "把模型和密钥送过去",
        "Sends the models and their keys",
      ),
      at(
        "library/machine/src/install-server.ts",
        "把同一版本装过去",
        "Installs the same version there",
      ),
    ],
    places: ["capabilities/machines/sessions", "capabilities/machines/install"],
    lines: [
      { from: "entrances/web", to: SERVER_ID, step: 1, quiet: true },
      { from: "entrances/desktop", to: SERVER_ID, step: 1 },
      { from: SERVER_ID, to: MACHINES.id, step: 2, both: true },
    ],
  },
  {
    id: "platform",
    tone: "outside",
    title: t("从聊天软件发消息", "Write from a chat app"),
    line: t(
      "你的服务器主动连到聊天平台，不需要公网地址。",
      "Your server connects to the platform itself and needs no public address.",
    ),
    more: t(
      "1. 你在聊天软件里给机器人发消息，消息先到平台。\n2. 你的服务器一直连着平台，把消息取回来。\n3. 绑定的那段对话开始一个 Task，和在页面里发一样。\n\n回答写完就发回聊天软件，里面提到的文件一起送达。需要审批时，聊天里会提醒你回到页面处理。",
      "1. You write to the bot in the chat app, and the message reaches the platform.\n2. Your server keeps a connection to the platform and picks the message up.\n3. The chat bound to that bot starts a Task, as if you had typed on the page.\n\nEach finished reply goes back to the chat app, with the files it mentions. If a tool needs approval, the bot tells you to go to the page.",
    ),
    code: [
      at(
        "library/messaging/src/bridge.ts",
        "取回消息，发出回答",
        "Takes messages in and sends replies out",
        "MessagingBridge",
      ),
      at(
        "library/messaging/src/reply-files.ts",
        "挑出回答里提到的文件",
        "Finds the files a reply mentions",
      ),
    ],
    places: ["capabilities/world", "capabilities/world/binding"],
    lines: [
      { from: "entrances/messaging", to: PLATFORMS.id, step: 1, both: true },
      { from: PLATFORMS.id, to: SERVER_ID, step: 2, both: true },
      { from: SERVER_ID, to: "capabilities/agent", step: 3 },
      { from: "capabilities/agent", to: "capabilities/session", step: 3 },
    ],
  },
];

const VIEW = "runtime:";
const partsOf = (flow: Flow): string[] => [
  ...flow.lines.flatMap(({ from, to }) => [from, to]),
  ...(flow.also ?? []),
];

const items: Record<string, ViewItem> = {
  registry: {
    title: t("npm 与 GitHub", "npm and GitHub"),
    line: t(
      "插件包真正下载的地方，索引只负责让人找到它。",
      "Where the package itself comes from. The index only helps you find it.",
    ),
    code: [
      at("library/plugin/src/source.ts", "可以从哪里安装", "What may be installed from where"),
    ],
    places: ["extensions/delivery"],
  },
  ...Object.fromEntries(FLOWS.map((flow) => [flow.id, flow])),
};

const PARTS: readonly Part[] = [
  ...CLIENTS,
  SERVER,
  ...INSIDE,
  ...TOOLS,
  ...DISK,
  MODELS,
  ...SOURCES,
  MACHINES,
  PLATFORMS,
];
/** The titled areas, which are places as well. */
export const AREAS = {
  clients: "entrances",
  project: "capabilities/project",
  tools: "capabilities/agent/tools",
  disk: "engine/disk",
  sources: "extensions/delivery",
} as const;

export const runtime: ViewData = {
  places: () =>
    [...PARTS.map(({ id }) => id), ...Object.values(AREAS)].filter((id) => !id.startsWith(VIEW)),
  items,
  /** A flow goes with its boxes, a box with those at the other end of its lines. */
  near(id) {
    const flow = FLOWS.find((one) => VIEW + one.id === id);
    if (flow) return partsOf(flow);
    return FLOWS.flatMap(({ lines }) => lines).flatMap(({ from, to }) =>
      from === id ? [to] : to === id ? [from] : [],
    );
  },
};
