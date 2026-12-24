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
    info: "「停止」会中断正在进行的回复，对话保留。单击选中一行，等待审批的一行则直接打开到它的问题；用行内的打开按钮或回车进入对话，右键可打开操作菜单。",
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
    /** The line of numbers under the title. */
    userCount: (n: number): string => `${n} 位用户`,
    appCount: (n: number): string => `${n} 个应用`,
    requestCount: (n: number): string => `${n} 次请求`,
    costOf: (money: string): string => `费用 ${money}`,
    sessionCount: "会话",
    /** The two groups of the flat list. */
    runningCount: (n: number): string => `${n} 个运行中`,
    idleCount: (n: number): string => `${n} 个空闲`,
    nothingRuns: "现在没有任务在运行。",
    /** Stops what a session does now and keeps the conversation. */
    stop: "停止",
    /**
     * Between two replies: what Stop ends is the commands and subagents still at work. How many
     * stands under the title; in the button a number would not fit its column in English.
     */
    stopCommands: (_count: number): string => "停止命令",
    stopSubagents: (_count: number): string => "停止子 Agent",
    stopAll: "全部停止",
    stopNamed: (word: string, title: string): string => `${word}：${title}`,
    stopFailed: (reason: string): string => `没能停止：${reason}`,
    /** The line under a running session's title, while it runs no command. */
    replyingNow: "正在回复",
    compactingNow: "正在压缩上下文",
    processCount: (n: number): string => `${n} 个进程`,
    /** Column headers of the monitor table. */
    colStatus: "状态",
    colLastActive: "最近活动",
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
    /** What opened a Session other than a person's own chat: the CLI, or an app's page. */
    fromCli: "来自命令行",
    fromApp: (app: string): string => `来自 ${app}`,
    /** One Session's row and context menu actions. */
    untitledSession: "新对话",
    running: "运行中",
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
    showMoreIdle: "显示更多",
    showLessIdle: "只看最近 5 个",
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
    pid: (pid: number): string => `PID ${pid}`,
    /** System-usage collection (the plugin's setting): an administrator's entry in the header's menu, and what the title's "?" says of it to them and to a member. */
    usage: "采集 CPU 与内存",
    usageStop: "停止采集 CPU 与内存",
    usageInfo: "CPU 与内存的采集在「…」里开关，对本服务端上的所有人生效，只在本页打开时读取。",
    usageOffMember: "未采集 CPU 与内存，管理员可以在本页开启。",
    usageFailed: (on: boolean, reason: string): string =>
      `无法${on ? "开启" : "关闭"}采集：${reason}`,
  },
};

const en: typeof zh = {
  tasks: {
    title: "Task Manager",
    info: "Stop cuts off the reply in progress and keeps the conversation. A click selects a row; on one that waits for an approval, it opens the question. Open any conversation with the row's open button or Enter, or right-click for actions.",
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
    userCount: (n: number): string => `${n} ${n === 1 ? "user" : "users"}`,
    appCount: (n: number): string => `${n} ${n === 1 ? "app" : "apps"}`,
    requestCount: (n: number): string => `${n} ${n === 1 ? "request" : "requests"}`,
    costOf: (money: string): string => `Cost ${money}`,
    sessionCount: "Sessions",
    runningCount: (n: number): string => `${n} running`,
    idleCount: (n: number): string => `${n} idle`,
    nothingRuns: "Nothing is running right now.",
    stop: "Stop",
    stopCommands: (count: number): string => (count > 1 ? "Stop commands" : "Stop command"),
    stopSubagents: (count: number): string => (count > 1 ? "Stop subagents" : "Stop subagent"),
    stopAll: "Stop all",
    stopNamed: (word: string, title: string): string => `${word}: ${title}`,
    stopFailed: (reason: string): string => `Couldn't stop it: ${reason}`,
    replyingNow: "Replying",
    compactingNow: "Compacting the context",
    processCount: (n: number): string => `${n} ${n === 1 ? "process" : "processes"}`,
    colStatus: "Status",
    colLastActive: "Last active",
    colTokens: "Tokens",
    colCpu: "CPU",
    colMemory: "Memory",
    sortBy: "Sort by",
    sortDirection: (desc: boolean): string =>
      desc ? "High to low, press to reverse" : "Low to high, press to reverse",
    userSessions: (n: number): string => `${n} ${n === 1 ? "session" : "sessions"}`,
    appMeta: (project: string, agent: string): string => `${project} › ${agent}`,
    directSessions: "Direct sessions",
    fromCli: "From the CLI",
    fromApp: (app: string): string => `From ${app}`,
    untitledSession: "New chat",
    running: "Running",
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
    showMoreIdle: "Show more",
    showLessIdle: "Only the latest 5",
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
    pid: (pid: number): string => `PID ${pid}`,
    usage: "Collect CPU and memory",
    usageStop: "Stop collecting CPU and memory",
    usageInfo:
      "CPU and memory collection is switched in the “…” menu, for everyone on this server, and read only while this page is open.",
    usageOffMember: "CPU and memory are not collected. An administrator can turn this on here.",
    usageFailed: (on: boolean, reason: string): string =>
      `Could not turn collection ${on ? "on" : "off"}: ${reason}`,
  },
};

export const S = defineStrings({ zh, en });
