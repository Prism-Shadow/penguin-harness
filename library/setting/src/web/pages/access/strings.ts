/** The page's own texts, zh and en; what the pages share is `S.settingsPage`. Read as `T` at render time. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

export const zh = {
  title: "新对话里，Agent 可以做什么",
  /** Under the card: what a new default reaches, and where one conversation is changed. */
  scope: "只影响之后的新对话。单个对话在输入框下的权限按钮里改。",
  permission: "权限",
  may: {
    readWorkspace: "读取工作区的文件",
    changeWorkspace: "修改工作区的文件",
    readComputer: "读取电脑上的其他文件",
    changeComputer: "修改电脑上的其他文件",
    online: "上网",
    local: "连接这台电脑上的服务",
    run: "运行命令",
  },
  yes: "可以",
  no: "不可以",
  /** In a cell: it may, once you said yes. */
  asks: "先问",
  /** Between two sentences. */
  gap: "",
  also: {
    commands: "命令也受同样的限制。",
    commandsTemp: "命令也受同样的限制；临时文件夹始终可写。",
    hidden: "管理员屏蔽的路径，在有限制的权限下读不到。",
    wsl: "WSL 沙箱默认不让 Agent 看到工作区以外的 Windows 磁盘。",
    policy: "Project 的安全策略仍可能先问，例如删除整个文件夹之前。",
    mcp: "通过网址连接的 MCP 服务器不受网络限制。",
    mcpAndBrowser: "浏览器和通过网址连接的 MCP 服务器不受网络限制。",
  },
  /** An ask mode a Project pins for its own new conversations. */
  pinned: (project: string, mode: string): string =>
    `「${project}」给自己的新对话定了「${mode}」，在这个 Project 里以它为准。`,
  pinnedOpen: "Project 设置",
  /** Runs nobody watches: there is no one to ask. */
  unattended: "定时任务新开的对话、应用和公司模式的对话没有人在旁边回答，所以不会先问。",
  /** The same under a default that denies every call: they are not denied. */
  unattendedDenied: "定时任务新开的对话、应用和公司模式的对话不受「全部拒绝」限制，不会先问。",
  /** Beside a preset that waits for a backend, with a button that installs one. */
  waiting: "标着「需要沙箱后端」的权限，装好后端才能用。",
  /** The default permission could not be read. */
  unread: (reason: string): string => `没能读取默认权限：${reason}`,
  level: "默认权限",
  recommended: "推荐",
  /** The column of a default that is no preset. */
  own: "现在的设置",
  /** Under a preset that can't be chosen on this machine. */
  blocked: {
    "no-backend": "需要沙箱后端",
    unavailable: "沙箱后端没有通过检查",
    "local-unsupported": "这里的沙箱不能限制网络",
    "none-unsupported": "这里的沙箱不能断开网络",
    "mask-unsupported": "这里的沙箱不能屏蔽路径",
    "temp-unsupported": "这里的沙箱不能关闭临时文件夹",
    /** All of it together, though each part may be there. */
    short: "这里的沙箱做不到",
  },
  /** For someone who can't change the default. */
  member: (level: string): string => `默认权限是「${level}」，由管理员决定。`,
  memberCustom: "默认权限由管理员决定。",
  memberOwn: "在单个对话里，你可以用输入框下的权限按钮改。",
  /** Where the default confines the files or the network. */
  memberHeld: "在单个对话里，你可以用输入框下的权限按钮改，但文件和网络不能比这里更宽。",

  loosen: {
    title: (level: string): string => `让新对话默认使用「${level}」？`,
    offTitle: "关闭沙箱？",
    /** Several permissions in one line. */
    list: (names: readonly string[]): string => names.join("、"),
    unasked: (what: string): string => `不再先问你：${what}`,
    opened: (what: string): string => `现在可以：${what}`,
    asked: (what: string): string => `先问你，同意后可以：${what}`,
    unattended: (what: string): string =>
      `定时任务新开的对话、应用和公司模式的对话没有人回答，不会先问，直接可以：${what}`,
    /** Everything from now on; what held until now can't be told. */
    free: "新对话能读写任何文件、访问任何网址，不先问你。",
    /** What holds now, or what will, can't be told. */
    unknown: "看不出这样改会不会让 Agent 做得更多。",
    hidden: "屏蔽的路径不再对 Agent 隐藏。",
    /** Paths taken off the list; `more` are counted only. */
    unmasked: (paths: readonly string[], more: number): string =>
      `不再屏蔽：${paths.join("、")}${more > 0 ? `，还有 ${more} 个` : ""}`,
    temp: "有限制的对话也能修改临时文件夹里的文件。",
    drives: "Agent 能读到工作区以外的 Windows 磁盘，包括你的用户目录。",
    /** `name` is empty for the program the backend brings. */
    holder: (name: string): string =>
      `改由${name === "" ? "后端默认的程序" : `「${name}」`}来限制 Agent。它不一定拦得住同样的事。`,
    /** The server's settings could not be read again. */
    unread: "没能读到服务端现在的设置，看不出这样改会不会让 Agent 做得更多。",
    /** Whom it reaches; `where` names another machine. */
    newOnes: (where: string | null): string =>
      `对${where === null ? "这台服务端" : `「${where}」`}上所有人的新对话生效，已有的对话不变。`,
    allOfThem: (where: string | null): string =>
      `对${where === null ? "这台服务端" : `「${where}」`}上所有人的对话生效，已有的对话也会变。`,
    yes: (level: string): string => `改为${level}`,
    offYes: "关闭沙箱",
    tempTitle: "允许修改临时文件夹？",
    tempYes: "允许",
    drivesTitle: "让 Agent 读取 Windows 磁盘？",
    drivesYes: "允许",
    saveTitle: "这次保存可能让 Agent 做得更多。保存吗？",
    saveYes: "保存",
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
  advancedHolds: "沙箱开关、预设表、临时文件夹、屏蔽路径、沙箱后端",
};

export const en: typeof zh = {
  title: "What Agents can do in a new conversation",
  scope:
    "Only new conversations change. A single one has its own permission button under the message box.",
  permission: "Permission",
  may: {
    readWorkspace: "Read files in the workspace",
    changeWorkspace: "Change files in the workspace",
    readComputer: "Read other files on the computer",
    changeComputer: "Change other files on the computer",
    online: "Go online",
    local: "Reach services on this computer",
    run: "Run commands",
  },
  yes: "Yes",
  no: "No",
  asks: "Asks",
  gap: " ",
  also: {
    commands: "Commands have the same limits.",
    commandsTemp: "Commands have the same limits; temporary folders can always be written.",
    hidden: "Masked paths can't be read wherever a permission has limits.",
    wsl: "Unless its settings say otherwise, the WSL sandbox hides Windows drives outside the workspace.",
    policy: "A Project's security policy may still ask, for example before deleting a folder.",
    mcp: "The network limit doesn't hold MCP servers reached by a web address.",
    mcpAndBrowser:
      "The network limit doesn't hold the browser or MCP servers reached by a web address.",
  },
  pinned: (project, mode) =>
    `${project} sets “${mode}” for its own new conversations, and that applies in this Project.`,
  pinnedOpen: "Project settings",
  unattended:
    "Conversations opened by a scheduled task, an app or company mode have nobody there to answer, so they don't ask.",
  unattendedDenied:
    "Conversations opened by a scheduled task, an app or company mode are not denied, and don't ask.",
  waiting: "Permissions marked “Needs a sandbox backend” work once one is installed.",
  unread: (reason) => `Could not read the default permission: ${reason}`,
  level: "Default permission",
  recommended: "Recommended",
  own: "Current setting",
  blocked: {
    "no-backend": "Needs a sandbox backend",
    unavailable: "The sandbox backend failed its check",
    "local-unsupported": "The sandbox here can't limit the network",
    "none-unsupported": "The sandbox here can't cut the network",
    "mask-unsupported": "The sandbox here can't mask paths",
    "temp-unsupported": "The sandbox here can't close temporary folders",
    short: "The sandbox here can't hold this",
  },
  member: (level) => `The default permission is “${level}”. An administrator decides it.`,
  memberCustom: "An administrator decides the default permission.",
  memberOwn:
    "You can change a single conversation with the permission button under its message box.",
  memberHeld:
    "You can change a single conversation with the permission button under its message box, but not to more files or network than here.",
  loosen: {
    title: (level) => `Start new conversations with “${level}”?`,
    offTitle: "Turn the sandbox off?",
    list: (names) => names.map((n) => n.charAt(0).toLowerCase() + n.slice(1)).join(", "),
    unasked: (what) => `No longer asks first: ${what}`,
    opened: (what) => `Allowed from now on: ${what}`,
    asked: (what) => `Allowed once you say yes: ${what}`,
    unattended: (what) =>
      `Conversations opened by a scheduled task, an app or company mode have nobody to ask, so for them this is allowed at once: ${what}`,
    free: "New conversations can use any file and address without asking you first.",
    unknown: "It can't be told whether this lets Agents do more.",
    hidden: "Masked paths are no longer hidden from Agents.",
    unmasked: (paths, more) =>
      `No longer masked: ${paths.join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
    temp: "Conversations with limits can change files in the temporary folder too.",
    drives: "Agents can read the Windows drives outside the workspace, your user folder included.",
    holder: (name) =>
      `${name === "" ? "The backend's own program" : `“${name}”`} will hold Agents instead. It may not stop the same things.`,
    unread:
      "The server's settings could not be read, so it can't be told whether this lets Agents do more.",
    newOnes: (where) =>
      `This is for everyone's new conversations on ${where ?? "this server"}. Existing ones stay as they are.`,
    allOfThem: (where) =>
      `This is for everyone's conversations on ${where ?? "this server"}, existing ones too.`,
    yes: (level) => `Use ${level}`,
    offYes: "Turn off the sandbox",
    tempTitle: "Let Agents change the temporary folder?",
    tempYes: "Allow",
    drivesTitle: "Let Agents read the Windows drives?",
    drivesYes: "Allow",
    saveTitle: "Saving may let Agents do more. Save?",
    saveYes: "Save",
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
  advancedHolds: "Sandbox switch, presets table, temporary folder, masked paths, sandbox backends",
};

export const T = defineStrings({ zh, en });
