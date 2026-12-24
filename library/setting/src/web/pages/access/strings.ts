/** The page's own texts, zh and en; what the pages share is `S.settingsPage`. Read as `T` at render time. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

export const zh = {
  title: "新对话里，Agent 能碰什么",
  /** Under the card: what a new default reaches, and where one conversation is changed. */
  scope: "只影响之后的新对话。单个对话在输入框下的权限按钮里改。",
  areas: {
    workspace: "工作区",
    computer: "电脑上的其他文件",
    network: "网络",
    run: "运行命令",
  },
  says: {
    write: "可以读，也可以改",
    writeAsksChanges: "可以读，改之前先问你",
    writeAsks: "读和改之前都先问你",
    look: "可以读，不能改",
    lookAsks: "读之前先问你，不能改",
    filesClosed: "不能读，也不能改",
    online: "可以上网",
    onlineAsks: "上网之前先问你",
    local: "只能连这台电脑",
    offline: "不能上网",
    networkClosed: "用不了",
    runs: "直接运行，不先问你",
    runAsks: "每条命令都先问你",
    runClosed: "每条命令都会被拒绝",
  },
  also: {
    temp: "临时文件夹不受文件限制，可以写。",
    hidden: "被屏蔽的路径读不到。",
    policy: "Project 的安全策略仍可能先问，例如删除整个文件夹之前。",
    mcp: "通过网址连接的 MCP 服务器不受网络限制。",
    mcpAndBrowser: "浏览器和通过网址连接的 MCP 服务器不受网络限制。",
  },
  /** An ask mode a Project pins for its own new conversations. */
  pinned: (project: string, mode: string): string =>
    `「${project}」给自己的新对话定了「${mode}」，在这个 Project 里以它为准。`,
  pinnedOpen: "Project 设置",
  /** Runs nobody watches: there is no one to ask. */
  unattended: "定时任务、应用和公司模式的对话没有人在旁边回答，所以不会先问。",
  level: "默认权限",
  /** Under a card's name. */
  short: {
    nothing: "什么都不能做",
    asks: "每一步都先问你",
    asksChanges: "改动之前先问你",
    everywhere: "整台电脑都能改",
    workspace: "只能改工作区",
    look: "只能看，不能改",
  },
  recommended: (short: string): string => `推荐 · ${short}`,
  custom: "现在的默认值不是下面任何一个预设。",
  /** Under a card that can't be chosen on this machine. */
  blocked: {
    unavailable: "沙箱后端没有通过检查",
    "local-unsupported": "这里的沙箱不能限制网络",
    "none-unsupported": "这里的沙箱不能断开网络",
    "mask-unsupported": "这里的沙箱不能屏蔽路径",
  },
  /** For someone who can't change the default. */
  member: (level: string): string => `默认权限是「${level}」，由管理员决定。`,
  memberCustom: "默认权限由管理员决定。",
  memberOwn: "在单个对话里，你可以用输入框下的权限按钮改；文件和网络不能比这里更宽。",
  loosen: {
    title: (level: string): string => `让新对话默认使用「${level}」？`,
    offTitle: "关闭沙箱？",
    files: {
      "workspace-write": "Agent 可以修改工作区里的文件。",
      "danger-full-access": "Agent 可以修改这台电脑上你能修改的任何文件，不只是工作区。",
      "read-only": "",
    },
    network: {
      open: "Agent 的命令可以访问任何网址。",
      local: "Agent 的命令可以连接这台电脑上的服务。",
      none: "",
    },
    asks: {
      "allow-all": "Agent 不再先问你，直接运行命令和修改文件。",
      "read-only": "Agent 读文件不再先问你；运行命令和修改文件仍会先问。",
      "always-ask": "Agent 可以使用工具，每次先问你。",
      "deny-all": "",
    },
    hidden: "屏蔽的路径不再对 Agent 隐藏。",
    everyone: "对这台服务端上所有人的新对话生效，已有的对话不变。",
    yes: (level: string): string => `改为${level}`,
    offYes: "关闭沙箱",
  },
  refused: {
    title: "Agent 现在什么命令都运行不了",
    none: "默认权限需要沙箱来限制，但这台机器上没有可用的沙箱后端。新对话里的每条命令和每次读写文件都会被拒绝。",
    failed: (name: string, reason: string): string =>
      `默认权限需要沙箱来限制，但沙箱后端 ${name} 没有通过检查：${reason}。新对话里的每条命令和每次读写文件都会被拒绝。`,
    short:
      "这台机器上的沙箱做不到默认权限要求的限制。新对话里的每条命令和每次读写文件都会被拒绝。请选别的默认权限，或在「高级」里放宽。",
    member: "请管理员处理。",
    install: "安装沙箱后端",
    check: "重新检查",
  },
  sandbox: "沙箱",
  sandboxHint: "打开：新对话从默认权限开始。关闭：新对话能读写任何文件、访问任何网址，不先问你。",
  advancedHolds: "沙箱开关、预设表、临时目录、屏蔽路径、沙箱后端",
};

export const en: typeof zh = {
  title: "What Agents can touch in a new conversation",
  scope:
    "Only new conversations change. A single one has its own permission button under the message box.",
  areas: {
    workspace: "Workspace",
    computer: "Other files on the computer",
    network: "Network",
    run: "Running commands",
  },
  says: {
    write: "Can read and change files",
    writeAsksChanges: "Can read, asks before changes",
    writeAsks: "Asks before reading or changing",
    look: "Can read, can't change",
    lookAsks: "Asks before reading, can't change",
    filesClosed: "Can't read or change files",
    online: "Can go online",
    onlineAsks: "Asks before going online",
    local: "Can only reach this computer",
    offline: "Can't go online",
    networkClosed: "Not available",
    runs: "Runs commands without asking",
    runAsks: "Asks before every command",
    runClosed: "Every command is refused",
  },
  also: {
    temp: "Temporary folders are the exception: Agents can write there.",
    hidden: "Masked paths can't be read.",
    policy: "A Project's security policy may still ask, for example before deleting a folder.",
    mcp: "The network limit doesn't hold MCP servers reached by a web address.",
    mcpAndBrowser:
      "The network limit doesn't hold the browser or MCP servers reached by a web address.",
  },
  pinned: (project, mode) =>
    `${project} sets “${mode}” for its own new conversations, and that applies in this Project.`,
  pinnedOpen: "Project settings",
  unattended:
    "Scheduled tasks, apps and company mode conversations have nobody there to answer, so they don't ask.",
  level: "Default permission",
  short: {
    nothing: "Can do nothing",
    asks: "Asks before every step",
    asksChanges: "Asks before changes",
    everywhere: "Can change the whole computer",
    workspace: "Changes only the workspace",
    look: "Looks, changes nothing",
  },
  recommended: (short) => `Recommended · ${short}`,
  custom: "The default in use is none of the presets below.",
  blocked: {
    unavailable: "The sandbox backend failed its check",
    "local-unsupported": "The sandbox here can't limit the network",
    "none-unsupported": "The sandbox here can't cut the network",
    "mask-unsupported": "The sandbox here can't mask paths",
  },
  member: (level) => `The default permission is “${level}”. An administrator decides it.`,
  memberCustom: "An administrator decides the default permission.",
  memberOwn:
    "You can change a single conversation with the permission button under its message box, but not to more files or network than here.",
  loosen: {
    title: (level) => `Start new conversations with “${level}”?`,
    offTitle: "Turn the sandbox off?",
    files: {
      "workspace-write": "Agents can change files in the workspace.",
      "danger-full-access":
        "Agents can change any file on this computer that you can, not only the workspace.",
      "read-only": "",
    },
    network: {
      open: "Agents' commands can reach any address.",
      local: "Agents' commands can reach services on this computer.",
      none: "",
    },
    asks: {
      "allow-all": "Agents run commands and change files without asking you first.",
      "read-only":
        "Agents read files without asking. They still ask before running commands and changing files.",
      "always-ask": "Agents can use tools, and ask you each time.",
      "deny-all": "",
    },
    hidden: "Masked paths are no longer hidden from Agents.",
    everyone:
      "This is for everyone's new conversations on this server. Existing ones stay as they are.",
    yes: (level) => `Use ${level}`,
    offYes: "Turn off the sandbox",
  },
  refused: {
    title: "Agents can't run any command right now",
    none: "The default permission needs a sandbox, and this machine has no sandbox backend that works. Every command, and every file an Agent reads or writes, is refused in new conversations.",
    failed: (name, reason) =>
      `The default permission needs a sandbox, and the sandbox backend ${name} failed its check: ${reason}. Every command, and every file an Agent reads or writes, is refused in new conversations.`,
    short:
      "The sandbox on this machine can't enforce the default permission. Every command, and every file an Agent reads or writes, is refused in new conversations. Choose another default, or loosen it under Advanced.",
    member: "Ask an administrator to fix this.",
    install: "Install sandbox backend",
    check: "Check again",
  },
  sandbox: "Sandbox",
  sandboxHint:
    "On: new conversations start with the default permission. Off: they can use any file and address without asking.",
  advancedHolds:
    "Sandbox switch, presets table, temporary directory, masked paths, sandbox backends",
};

export const T = defineStrings({ zh, en });
