/**
 * The Task Manager's UI copy: its own zh and en tables, outside the app dictionaries. Read as `S`
 * inside this folder (the face's live view, `defineStrings` in @prismshadow/penguin-web-plugin,
 * answers from the table of the language on screen, so components keep reading `S.tasks.*` at
 * render time and a language switch still reaches them). A new string is added here, to both
 * tables, and nowhere else — `en` is typed by `zh`, so a key missing from it is a type error.
 */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  tasks: {
    title: "任务管理器",
    info: "空闲会话只显示最近 5 个，其余在列表末尾展开。单击只选中一行；用行内的打开按钮或回车进入对话，右键可打开操作菜单。",
    /** Shown while the first answer is on its way. */
    loading: "正在读取任务树…",
    /** The first answer failed; `reason` is the server's words. */
    loadFailed: (reason: string): string => `无法读取任务树：${reason}`,
    /** Nothing runs: no session of the caller's Projects is listed. */
    empty: "现在没有会话。",
    emptyHint: "开一个会话（应用的或对话的都行），它就会出现在这里。",
    newChat: "新建对话",
    retry: "重试",
    /** The header's refresh button (its tooltip and name), and what its spinner announces. */
    refresh: "刷新",
    refreshing: "正在刷新…",
    /** The view switcher's name, and the "?" beside the title. */
    viewLabel: "视图",
    viewFlat: "平铺",
    viewTree: "树形",
    /** The single-line machine summary strip at the top of the page. */
    machine: "机器",
    /**
     * Counted phrases come as parts, each set unbroken and joined with `listSep`: CJK text may
     * otherwise break between a measure word and its noun ('2 个' / '应用').
     */
    listSep: "，",
    machineSummary: (users: number, apps: number): string[] => [
      `${users} 位用户`,
      `${apps} 个应用`,
    ],
    totalTokens: "Token",
    requestCount: (n: number): string => `${n} 次请求`,
    totalCost: "费用",
    sessionCount: "会话",
    sessionBreakdown: (running: number, shownIdle: number, totalIdle: number): string[] =>
      totalIdle > shownIdle
        ? [`${running} 个运行中`, `空闲显示 ${shownIdle}/${totalIdle}`]
        : [`${running} 个运行中`, `${shownIdle} 个空闲`],
    processCount: (n: number): string => `${n} 个进程`,
    /** Column headers of the monitor table. */
    colStatus: "状态",
    colTokens: "Token",
    colCpu: "CPU",
    colMemory: "内存",
    /** The phone-width sort control, standing in for the sortable column heads. */
    sortBy: "排序方式",
    sortDirection: (desc: boolean): string => (desc ? "从高到低，点按反转" : "从低到高，点按反转"),
    /** One user section and its app / direct-session groups. */
    userSessions: (n: number): string => `${n} 个会话`,
    appMeta: (project: string, agent: string): string => `${project} › ${agent}`,
    directSessions: "直接会话",
    /** What opened a Session, in words: a person, the CLI, or (in the flat list) an app's page. */
    startedByYou: "由你发起",
    fromCli: "来自命令行",
    fromApp: (app: string): string => `来自 ${app}`,
    /** One Session's row and context menu actions. */
    untitledSession: "新对话",
    running: "运行中",
    compacting: "压缩上下文",
    idle: "空闲",
    openSession: "打开会话",
    openInNewTab: "在新标签页中打开",
    expandProcesses: "展开进程列表",
    collapseProcesses: "收起进程列表",
    toggleProcesses: "展开或收起进程列表",
    copySessionId: "复制会话 ID",
    copiedSessionId: "已复制会话 ID",
    copyFailed: "没能复制。",
    killSession: "终止并归档对话",
    killedSession: "已终止并归档对话",
    killSessionFailed: (reason: string): string => `无法终止并归档对话：${reason}`,
    /** Kill & archive confirms first: it stops the chat's processes and cuts off a reply. */
    killSessionConfirmTitle: (title: string): string => `终止并归档「${title}」？`,
    killSessionConfirmBody: (processes: number): string =>
      processes > 0
        ? `它的 ${processes} 个进程会被终止，正在进行的回复会中断。对话会移到已归档对话，可以恢复。`
        : "正在进行的回复会中断。对话会移到已归档对话，可以恢复。",
    killSessionConfirmAction: "终止并归档",
    cancel: "取消",
    /** Process context menu actions (signals and copy). */
    signalSigterm: "终止进程 (SIGTERM)",
    signalSigint: "中断进程 (SIGINT)",
    signalSighup: "挂起信号 (SIGHUP)",
    signalSigkill: "强制终止 (SIGKILL)",
    removeExitedProcess: "移除已退出进程",
    /** SIGKILL confirms first: the process cannot save or clean up, and it cannot be undone. */
    sigkillConfirmTitle: (command: string): string => `强制终止 ${command}？`,
    sigkillConfirmBody: "进程会立即结束，来不及保存或清理。此操作无法撤销。",
    sigkillConfirmAction: "强制终止",
    sentProcessSignal: (signal: string): string => `已发送信号 ${signal}`,
    removedExitedProcess: "已移除已退出进程",
    signalProcessFailed: (reason: string): string => `发送进程信号失败：${reason}`,
    copyProcessCommand: "复制命令",
    copiedProcessCommand: "已复制命令",
    copyProcessPid: "复制 PID",
    copiedProcessPid: "已复制 PID",
    /** Idle pagination controls. */
    showMoreIdle: (remaining: number): string => `展开更多空闲会话（还有 ${remaining} 个）`,
    showLessIdle: "收起空闲会话",
    /** One process row: its kind and its state. */
    toolCall: "工具",
    toolExecCommand: "命令",
    toolInputCommand: "命令输入",
    toolReadFile: "读取文件",
    toolWriteFile: "写入文件",
    toolEditFile: "编辑文件",
    toolRunSubagent: "子 Agent",
    toolInputSubagent: "子 Agent 输入",
    background: "后台命令",
    pending: "待审批",
    exited: "已退出",
    /** A figure nobody could take (a pending call, an exited process). */
    unmeasured: "—",
    /** A Session's, or a level's, Tokens as one line. */
    tokens: (total: string, requests: number): string => `${total} Token，${requests} 次请求`,
    /** Inline CPU and memory readings on a session or process row. */
    cpuUsage: (cpu: string): string => `CPU ${cpu}`,
    memoryUsage: (memory: string): string => `内存 ${memory}`,
    /** A stacked row's figures, each with its unit and no label row: "12.6k Token · 8.1% CPU · 96 MB". */
    figureTokens: (total: string): string => `${total} Token`,
    figureCpu: (cpu: string): string => `${cpu} CPU`,
    /** A pid's own line, when the process has one. */
    pid: (pid: number): string => `pid ${pid}`,
    /** The switch of system-usage collection (the plugin's setting), an administrator's, while it is off; its entry in the header's menu while it is on; the member's note while it is off. */
    usage: "采集 CPU 与内存",
    usageStop: "停止采集 CPU 与内存",
    usageInfo: "对本服务端上的所有人生效。只在本页打开时读取，无需更高权限。",
    usageOffMember: "未采集 CPU 与内存。管理员可以在本页开启。",
    usageFailed: (on: boolean, reason: string): string =>
      `无法${on ? "开启" : "关闭"}采集：${reason}`,
  },
};

const en: typeof zh = {
  tasks: {
    title: "Task Manager",
    info: "Only the 5 most recent idle sessions are listed; the rest open from the end of the list. A click only selects a row; open a conversation with the row's open button or Enter, or right-click for actions.",
    loading: "Reading the task tree…",
    loadFailed: (reason: string): string => `Could not read the task tree: ${reason}`,
    empty: "No sessions right now.",
    emptyHint: "Start a session — an app's or a chat's — and it appears here.",
    newChat: "New chat",
    retry: "Retry",
    refresh: "Refresh",
    refreshing: "Refreshing…",
    /** The view switcher's name, and the "?" beside the title. */
    viewLabel: "View",
    viewFlat: "Flat",
    viewTree: "Tree",
    machine: "Machine",
    listSep: ", ",
    machineSummary: (users: number, apps: number): string[] => [
      `${users} ${users === 1 ? "user" : "users"}`,
      `${apps} ${apps === 1 ? "app" : "apps"}`,
    ],
    totalTokens: "Tokens",
    requestCount: (n: number): string => `${n} ${n === 1 ? "request" : "requests"}`,
    totalCost: "Cost",
    sessionCount: "Sessions",
    sessionBreakdown: (running: number, shownIdle: number, totalIdle: number): string[] =>
      totalIdle > shownIdle
        ? [`${running} running`, `${shownIdle}/${totalIdle} idle shown`]
        : [`${running} running`, `${shownIdle} idle`],
    processCount: (n: number): string => `${n} ${n === 1 ? "process" : "processes"}`,
    colStatus: "Status",
    colTokens: "Tokens",
    colCpu: "CPU",
    colMemory: "Memory",
    sortBy: "Sort by",
    sortDirection: (desc: boolean): string =>
      desc ? "High to low, press to reverse" : "Low to high, press to reverse",
    userSessions: (n: number): string => `${n} ${n === 1 ? "session" : "sessions"}`,
    appMeta: (project: string, agent: string): string => `${project} › ${agent}`,
    directSessions: "Direct sessions",
    startedByYou: "Started by you",
    fromCli: "From the CLI",
    fromApp: (app: string): string => `From ${app}`,
    untitledSession: "New chat",
    running: "Running",
    compacting: "Compacting",
    idle: "Idle",
    openSession: "Open session",
    openInNewTab: "Open in new tab",
    expandProcesses: "Expand processes",
    collapseProcesses: "Collapse processes",
    toggleProcesses: "Toggle processes",
    copySessionId: "Copy session ID",
    copiedSessionId: "Copied session ID",
    copyFailed: "Couldn't copy it.",
    killSession: "Kill & archive session",
    killedSession: "Killed and archived session",
    killSessionFailed: (reason: string): string => `Could not kill session: ${reason}`,
    killSessionConfirmTitle: (title: string): string => `Kill and archive “${title}”?`,
    killSessionConfirmBody: (processes: number): string =>
      processes > 0
        ? `Its ${processes === 1 ? "1 process stops" : `${processes} processes stop`} and any reply in progress is cut off. The chat moves to Archived chats, where it can be restored.`
        : "Any reply in progress is cut off. The chat moves to Archived chats, where it can be restored.",
    killSessionConfirmAction: "Kill & archive",
    cancel: "Cancel",
    signalSigterm: "Terminate (SIGTERM)",
    signalSigint: "Interrupt (SIGINT)",
    signalSighup: "Hangup (SIGHUP)",
    signalSigkill: "Force kill (SIGKILL)",
    removeExitedProcess: "Remove exited process",
    sigkillConfirmTitle: (command: string): string => `Force kill ${command}?`,
    sigkillConfirmBody:
      "The process ends at once, with no chance to save or clean up. This cannot be undone.",
    sigkillConfirmAction: "Force kill",
    sentProcessSignal: (signal: string): string => `Sent ${signal} to process`,
    removedExitedProcess: "Removed exited process",
    signalProcessFailed: (reason: string): string => `Could not signal process: ${reason}`,
    copyProcessCommand: "Copy command",
    copiedProcessCommand: "Copied command",
    copyProcessPid: "Copy PID",
    copiedProcessPid: "Copied PID",
    showMoreIdle: (remaining: number): string => `Show more idle sessions (${remaining} more)`,
    showLessIdle: "Show fewer idle sessions",
    toolCall: "Tool",
    toolExecCommand: "Command",
    toolInputCommand: "Command input",
    toolReadFile: "Read file",
    toolWriteFile: "Write file",
    toolEditFile: "Edit file",
    toolRunSubagent: "Subagent",
    toolInputSubagent: "Subagent input",
    background: "Background",
    pending: "Pending",
    exited: "Exited",
    unmeasured: "—",
    tokens: (total: string, requests: number): string =>
      `${total} tokens, ${requests} ${requests === 1 ? "request" : "requests"}`,
    cpuUsage: (cpu: string): string => `CPU ${cpu}`,
    memoryUsage: (memory: string): string => `Mem ${memory}`,
    figureTokens: (total: string): string => `${total} tokens`,
    figureCpu: (cpu: string): string => `${cpu} CPU`,
    pid: (pid: number): string => `pid ${pid}`,
    usage: "Collect CPU and memory",
    usageStop: "Stop collecting CPU and memory",
    usageInfo:
      "For everyone on this server. Read only while this page is open, with no extra permissions.",
    usageOffMember: "CPU and memory are not collected. An administrator can turn this on here.",
    usageFailed: (on: boolean, reason: string): string =>
      `Could not turn collection ${on ? "on" : "off"}: ${reason}`,
  },
};

export const S = defineStrings({ zh, en });
