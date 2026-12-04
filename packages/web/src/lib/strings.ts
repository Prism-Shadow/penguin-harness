/**
 * UI copy (bilingual): this file holds the Chinese dictionary `zh` and the runtime
 * active dictionary `S`; the English dictionary lives in strings-en.ts (constrained
 * to the same shape by the `Strings` type). Locale preference is resolved by
 * state/locale.tsx, which calls `setActiveStrings` to switch and remounts the whole
 * tree keyed by locale, so `S.x` reads in components always reflect the current
 * language (module-level constants do not update on switch — keep reads inside components).
 * Keep domain terms capitalized in English — Workspace, Token, Task, Session, Project, Trace.
 * "agent" is a common noun: lowercase mid-sentence, capitalized only at the start of a
 * label/sentence or in a proper name (Agent State). zh names the SURFACE
 * 「智能体」 — the nav entry, the grouping option, the panel — and keeps "Agent" as-is
 * inside running prose, where it is the term of art rather than the thing being pointed at.
 */
import type { AccentChoice } from "@prismshadow/penguin-ui/boot";
import type { ThinkingLevelName } from "@prismshadow/penguin-core/interfaces";
import type { PeakWindows } from "./peak-windows";
import type { ProtocolClientType } from "./protocol-client-types";
import type { ModelGroupSort } from "../features/models/model-sort";
import type { StartPageSiteId } from "./browser-start-sites";
import { terminalZh } from "../features/terminal/strings";
import { EVOLUTION_DEMO } from "./evolution-demo";
import type {
  AgentAuthor,
  BuiltinBrowserCookieSkip,
  BuiltinBrowserImportNote,
  SemanticIdSuggestReason,
} from "@prismshadow/penguin-server/api";
import type { ImportExtensionRoute } from "./browser-import-route";

export const zh = {
  appName: "PenguinHarness",

  nav: {
    chat: "对话",
    newChat: "新建对话",
    agents: "智能体",
    plugins: "插件市场",
    usage: "成本中心",
    traces: "轨迹观测",
    /** The work-mode switch above the switcher row, and its default option (the other options are the contributed modes' own). */
    workMode: "工作模式",
    modeDev: "开发",
    // Collapsed-rail tooltips (product-specified wording; new chat reuses chat.newSessionMenu, the pages use their own titles, PageData.title).
    lastConversation: "最近一次对话",
    // The rail avatar's tooltip says what the control does; who is signed in stays in its accessible name.
    userSettings: "用户设置",
    collapseSidebar: "收起侧栏",
    expandSidebar: "展开侧栏",
    /** The handle on the pinned sidebar's edge: its accessible name and tooltip. */
    resizeSidebar: "调整侧栏宽度",
    /** The desktop window's title band: back and forward through the pages visited. */
    back: "后退",
    forward: "前进",
    collapseGroup: "折叠",
    expandGroup: "展开",
    pinGroup: "置顶分组",
    unpinGroup: "取消置顶",
    /** A nav entry's favourite toggle (a star): a favourite stays visible when the collapsible area folds. */
    pinEntry: "收藏",
    unpinEntry: "取消收藏",
    /** Company mode's page entries (S.nav.org.<key>, the COMPANY_NAV_KEYS manifest). */
    org: {
      overview: "概览",
      chart: "组织图",
      calendar: "日历",
      tickets: "工单",
      finance: "财务",
      handbook: "手册",
      /** The proposals page a plugin contributes (ORG_PAGE_RENDERERS); the row exists only while the plugin does. */
      proposals: "提案",
    },
  },

  /** The desktop window's own buttons, which the page draws at the title band's right end. */
  window: {
    minimize: "最小化",
    maximize: "最大化",
    restore: "向下还原",
    close: "关闭",
  },

  /** Machines page: the server's own ssh hosts, and installing this build on one. */
  machines: {
    pageTitle: "机器管理",
    /** Tooltip on the version in the header: what this server would install. */
    imageVersion: (version: string) => `本服务端版本：${version}`,
    noImage:
      "本服务端没有可推送的安装镜像。打包安装或 tarball 安装自带镜像，源码检出会在每次安装时自行构建；本服务端两者都不是。",
    /** A source checkout builds the image it installs; the build's own last lines follow this sentence. */
    checkoutImageFailed: "本服务端从源码检出运行，未能构建要装到机器上的安装镜像。构建输出：",
    empty: "没有可添加的机器。",
    /** The picker: a kind can offer hundreds of machines, so the panel is a fuzzy search over names. */
    search: "搜索机器…",
    noMatch: "没有匹配的机器。",
    /** The tag on this server's own row. */
    localTitle: "本服务端",
    noneInUse: "还没有在用的机器。",
    sshHint:
      "能加的机器来自已加载的机器种类：ssh 主机是本服务端账户用密钥就能 ssh 上去的主机（写在 ~/.ssh/config 里）；WSL 与容器由插件页启用对应插件后出现。",
    now: "刚刚",
    /** The chevron row at the foot of the picker's list: the matches it has not shown yet. */
    allHosts: (count: number) => `另有 ${count} 台`,
    expand: "展开",
    fewer: "收起",
    /** Defining a machine by hand, for a kind that takes it (an ssh Host block, a container); the form is the kind's own. */
    definition: {
      /** The one-word verbs on the buttons; the titles say what they do in full. */
      newVerb: "新建",
      configureVerb: "配置",
      newTitle: "新建机器",
      addTitle: (kind: string) => `新建机器：${kind}`,
      editTitle: (kind: string) => `配置机器：${kind}`,
      configure: "配置这台机器的定义",
      kind: "种类",
      add: "保存",
      forgetVerb: "移除",
      forgetWhy: "只从本服务端移除这份定义与机器记录；那边的东西（比如容器）不会被删除。",
      added: (name: string) => `已新建 ${name}。现在可以从「添加机器…」里启用它。`,
      saved: (name: string) => `已更新 ${name}。`,
      forgotten: (name: string) => `已移除 ${name}。`,
      foreign:
        "这份定义不是由 PenguinHarness 写入的，可能带有这里不认识的选项；请到它所在的地方编辑（ssh 主机即 ~/.ssh/config）。",
      noKinds: "已加载的机器种类都不接受手工新建。",
    },
    /** The verbs. */
    add: "添加机器…",
    addSelected: (count: number) => `启用这 ${count} 台`,
    use: "启用",
    stopUsing: "停用",
    /** One tap brings every machine behind this build forward (and reconnects it). */
    updateAll: (count: number) => `全部更新（${count}）`,
    updateAllConfirm: (count: number) =>
      `把这 ${count} 台机器更新到本服务端的版本？每台都会重装程序、重启服务并重新连接，期间正在用它的人会短暂断开。`,
    /** Asked before letting a machine go: the connection drops, the install stays. */
    stopUsingOne: (alias: string) =>
      `停用 ${alias}？本 Project 会断开与它的连接并不再列出它，正在经它进行的工作会中断。程序仍留在那台机器上，之后可以重新启用。`,
    /**
     * The one word for a machine's state, keyed by its reading; `serving` is this server's. The
     * card's status pill and the Machine dialog's both say it. A connected machine reads as
     * running, the word this server's own entry wears.
     */
    state: {
      serving: "运行中",
      queued: "排队中",
      working: "处理中",
      ready: "运行中",
      reconnecting: "重新连接中",
      /** A person stopped retrying: Retry is the way on. */
      reconnectStopped: "重连已停止",
      /** The attempts ran out, or ssh refused in a way no retry mends: Retry is the way on. */
      reconnectFailed: "重连失败",
      failed: "失败",
      installedOnly: "已安装",
      behind: "有新版本",
      restartNeeded: "需要重启",
      notConnected: "未连接",
      unreachable: "连不上",
      stopped: "已停止",
      linkedStopped: "已连接，服务未运行",
      notInstalled: "未安装",
      unknown: "未检查",
      /** The stored password was refused (or the host takes none): nothing retries until it changes. */
      signInRefused: "登录被拒",
    },
    /** A job's steps, as the caption under a working card's stepper. */
    phase: {
      build: "构建安装镜像…",
      check: "检查机器…",
      install: "安装程序…",
      handover: "传送构建…",
      restart: "重启服务…",
      connect: "建立连接…",
      sync: "同步配置…",
      stop: "停止服务…",
      remove: "删除程序…",
    },
    /** The same steps by name: the Machine dialog's step list. */
    step: {
      build: "构建安装镜像",
      check: "检查机器",
      install: "安装程序",
      handover: "传送构建",
      restart: "重启服务",
      connect: "建立连接",
      sync: "同步配置",
      stop: "停止服务",
      remove: "删除程序",
    },
    stepOf: (step: number, total: number) => `第 ${step}/${total} 步`,
    queued: "排队中，等前面的机器处理完。",
    working: "处理中…",
    failedAt: (step: string) => `失败于「${step}」。`,
    /** The forced install a failed job may offer. */
    replaceProgram: "强制安装",
    replaceProgramWhy: "即使版本已一致，也重新安装程序",
    replaceProgramConfirm: (alias: string) =>
      `在 ${alias} 上强制安装？无论那台机器上现在是什么，都会装上本服务端的构建并重启它的服务，正在用它的人会被打断。`,
    /** Refusals answered by machine id when a batch is queued. */
    refusedSelf: (alias: string) => `${alias} 就是本服务端所在的机器，无需添加。`,
    refusedUnknown: (alias: string) => `${alias} 已不在本服务端的机器列表里。`,
    /**
     * The new-chat composer's Agent picker while its workspace is on a machine and that machine's
     * Agents cannot be listed: why, from the machine state the Machines page shows too.
     */
    composer: {
      reconnecting: "那台机器正在重新连接…",
      reconnectStopped: "那台机器的自动重连已停止——请在「机器管理」页面重试",
      stopped: "那台机器的服务已停止——请在「机器管理」页面启动它",
      notConnected: "那台机器尚未连接——请在「机器管理」页面启用它",
      missing: "那台机器不在本 Project 的机器列表里",
      signInRefused: "那台机器拒绝了本服务端的登录——请在「机器管理」页面修改它的 SSH 设置",
      failed: (message: string) => `那台机器没有答复：${message}`,
    },
    refusedKind: (alias: string) => `${alias} 的机器种类没有加载：先在插件页启用它。`,
    /** A card whose kind is not loaded here: listed, with its record, and nothing can be done to it. */
    kindUnavailable: "种类不可用",
    /** The detail pane. */
    details: "详情",
    detailInstalled: "已安装",
    detailSince: "安装于",
    /** This server's own card says what build it runs and since when, not what was installed. */
    detailVersion: "版本",
    detailStarted: "启动于",
    detailServer: "对端服务",
    detailChecked: "上次检查",
    detailMachineId: "机器 ID",
    detailRoot: "服务端根目录",
    /** The API socket this server holds to the machine (machines-view's socketReading). */
    detailSocket: "API 套接字",
    socket: {
      connected: "已连接",
      dialling: "拨号中",
      refused: "被拒绝",
      unanswered: "连接不上",
      failed: "失败",
    },
    /** Why a machine reads as needing a restart: the status pill's hover. */
    restartNeededReason:
      "这台机器的版本和当前不一致，对话不会自动刷新。请点「重启服务」；还不行就点「重新安装」。",
    agentsUnreachable: "那台机器尚未连接——请在「机器管理」页面使用它",
    adminOnly: "只有管理员可以管理机器。",
    /** The notice under the title while machines carry another build; its action updates them all. */
    updateNotice: (count: number) => `${count} 台机器待更新`,
    /** A machine's card (machine-card.tsx): the stats line and the quick buttons beside it. */
    card: {
      /** How this server reaches the machine; the dialog says it in full. */
      local: "本机",
      ssh: "ssh",
      /** The pill beside the version of a machine on another build. */
      updateNeeded: "需要更新",
      update: "更新",
      /** A new conversation in this machine's temporary workspace. */
      use: "使用",
      settings: "设置",
      /** Hands the machine this Project's config now; an icon button, named by its hint. */
      syncConfig: "同步配置",
      delete: "删除",
      /** This server's own card: a delete that cannot be, said on its placeholder. */
      localUndeletable: "本服务端不能删除",
      /** Why Use waits, in the card's middle while no job moves there. */
      why: {
        reconnecting: "重新连接中…",
        reconnectingFor: (span: string) => `重新连接中… · 已 ${span}`,
        stopped: "服务已停止",
        notConnected: "未连接",
        notInstalled: "尚未安装",
        failed: "上次任务失败",
        windows: "暂时还不能连接 Windows 机器",
      },
    },
    /**
     * The Machine dialog (machine-detail-dialog.tsx): a header under the alias, the toolbar,
     * then Reconnecting, Progress and Details.
     */
    detail: {
      /** The header's line under the status: how this server reaches the machine. */
      describeRemote: (alias: string) => `通过已加载的机器类型连接的远程机器「${alias}」。`,
      describeLocal: "本服务端所在的机器，不经 ssh。",
      /** A machine on another build than this server's: the version this server would install. */
      newerAvailable: (version: string) => `有新版本 ${version}`,
      facts: "基本信息",
      progress: "处理进度",
      actions: "操作",
      /** Details: each fact's label, and the values said in words. */
      fact: {
        connection: "连接方式",
        viaSsh: (alias: string) => `ssh · ${alias}`,
        local: "本机，不经 ssh",
        host: "主机地址",
        root: "数据目录",
        service: "远端服务",
        serviceLocal: "服务",
        running: (port: number) => `运行中（端口 ${port}）`,
        stopped: "已停止",
        unreachable: "连不上",
        checked: "上次检查",
        installed: "已安装",
        version: "版本",
        latest: (version: string) => `${version}（最新）`,
        behind: (version: string, latest: string) => `${version} · 可更新到 ${latest}`,
        installedAt: "安装时间",
        started: "启动于",
        machineId: "机器 ID",
      },
      copyMachineId: "复制机器 ID",
      /** Progress: a job that finished well, in one line. */
      lastJobDone: "上次任务已完成。",
      failedAtStep: (step: string, message: string) => `在「${step}」这一步失败：${message}`,
      showLog: "查看日志",
      logLabel: "任务日志",
      /** The one thing to do for a machine, and what it does, said beside it. */
      primary: {
        update: "更新",
        updateWhy: (version: string) => `更新到 ${version}，会重启服务并重新连接。`,
        start: "启动服务",
        startWhy: "启动那台机器上的服务并连接。",
        connect: "连接",
        connectWhy: "连接到那台机器上的服务，没在运行就先启动它。",
        tryAgain: "重试连接",
        tryAgainWhy: "再次通过 ssh 连接；请先确认那台机器开着、网络通。",
        retry: "重试",
        retryWhy: "从头再跑一遍整个流程",
      },
      copyLog: "复制日志",
      /** A failed job's way out, under the failure. */
      retry: "重试",
      /** Under Retry when installing again may mend the failure: where that button is. */
      reinstallHint: "如果重试也不行，可以点上方的「重新安装」。",
      /** The connection check the server ran after the job failed, check by check. */
      checking: "正在检查这台机器…",
      /** The toolbar under the header: every verb the machine takes, in one row. */
      toolbar: {
        label: "机器操作",
        enable: "启用",
        update: "更新",
        stop: "停止服务",
        start: "启动服务",
        restart: "重启服务",
        syncConfig: "同步配置",
        configure: "配置 SSH",
        reinstall: "重新安装",
        uninstall: "卸载",
      },
      /** The line under the toolbar on the last config sync, and the notice of what it left behind. */
      configSync: {
        synced: (ago: string) => `配置已同步 · ${ago}`,
        failed: (detail: string) => `配置同步失败：${detail}`,
        envOnly: "环境变量里的模型密钥无法同步到这台机器，请先手动配置模型密钥。",
        skippedTitle: "这些模型没有同步到这台机器：",
        skippedModel: (model: string, reason: string) => `${model}：${reason}`,
        /** Why a built-in model of this server was refused: the machine's build does not list it yet. */
        notInMachineBuild: "这台机器的版本还没有这个内置模型；请先更新这台机器，再同步配置。",
      },
      /** The captions of the two groups of Actions: the single steps, and the ways out. */
      maintenance: "维护",
      leave: "退出",
      configureSsh: "配置机器",
      configureSshWhy: "修改该机器类型的连接定义",
      /**
       * The one sentence under the toolbar while some of its verbs wait: why, said plainly. The
       * greyed buttons already say which, so the sentence does not list them.
       */
      hold: {
        moving: "这台机器正在处理任务，完成后可用",
        noImage: "本服务端没有可安装的版本",
        noConnection: "当前没有连接，无需断开",
        unreachable: "上次检查时连不上这台机器",
      },
      /** The section while the server brings a machine it keeps connected back, or stopped trying. */
      reconnect: {
        title: "重新连接",
        trying: "重新连接中…",
        lasting: (span: string) => `已持续 ${span}`,
        attempt: (n: number) => `第 ${n} 次尝试`,
        next: (span: string) => `下次尝试在 ${span}后`,
        now: "正在尝试",
        lastError: "上次失败：",
        checked: "自动检查的结果：",
        /** The stored password was refused: no attempt runs until it is saved again. */
        stopped: "已停止重试",
      },
    },
    /**
     * The retry row while the server brings a machine back (the card's middle, the dialog's
     * Reconnecting section, a conversation on that machine): `n` is the attempt, `m` the
     * failures in a row that stop the streak.
     */
    retry: {
      /** An attempt running — and a wait whose moment has come. */
      trying: (n: number, m: number) => `正在尝试第 ${n}/${m} 次重连`,
      /** Waiting for the next attempt, the seconds ticking. */
      waiting: (seconds: number, n: number, m: number) => `${seconds} 秒后尝试第 ${n}/${m} 次重连`,
      /** The status pill's reason while it waits after a failure. */
      failed: (n: number, m: number) => `第 ${n}/${m} 次重连失败`,
      gaveUp: (m: number) => `${m} 次重连均失败`,
      /** A person stopped retrying. */
      cancelled: "已放弃重试",
      /** ssh refused in a way no retry mends; the reason after it says the fix. */
      stoppedSsh: "重连失败，需先解决 ssh 问题",
      /** The stored password was refused: no Retry, the fix is in the machine's SSH settings. */
      stoppedPassword: "登录被拒，已停止重连",
      retryNow: "立即重试",
      stop: "放弃重试",
      retry: "重试",
    },
    /** The confirmations the page asks before a verb that stops or removes something. */
    /** The single steps and the ways out the dialog offers, each with what it does in one line. */
    verbs: {
      install: "安装程序",
      installWhy: "把本服务端的版本装到这台机器上",
      connect: "重新连接",
      connectWhy: "重新连上这台机器，必要时先启动它的服务",
      restart: "重启服务",
      restartWhy: "重启这台机器上的服务",
      stopUsingWhy: "断开连接并移出本 Project，程序仍留在这台机器上",
      disconnect: "断开",
      disconnectWhy: "只断开连接，这台机器上的服务继续运行",
      release: "移出 Project",
      releaseWhy: "本 Project 不再列出它，连接和程序都不变",
      disconnectConfirm: (alias: string) =>
        `断开与 ${alias} 的连接？这条连接由使用它的所有 Project 共用，正在经它进行的工作会中断；那台机器上的服务继续运行，之后可以重新连接。`,
      releaseConfirm: (alias: string) =>
        `把 ${alias} 移出本 Project？它不再列在这里，本 Project 的模型配置也不再同步给它；那台机器上的程序与连接保持不变，之后可以从「添加机器…」重新启用。`,
    },
    /** The connection check's results in the Machine dialog, one plain sentence per check. */
    check: {
      title: "连接检查",
      skipped: (what: string) => `${what}：未检查。`,
      /** Each check by name, for the line that says it was not asked. */
      name: {
        ssh: "ssh 登录",
        platform: "系统",
        tools: "安装工具",
        download: "下载发布版",
        disk: "磁盘空间",
        port: "端口",
      },
      sshPass: (user: string, host: string) =>
        user === "" ? "能经 ssh 登录。" : `能以 ${user} 登录 ${host}。`,
      ssh: {
        "host-key-unknown": (alias: string) =>
          `本服务端还没连接过 ${alias}，后台连接无法确认新的主机密钥。请在本服务端的终端里运行一次 ssh ${alias}，并回答 yes。`,
        "host-key-changed": (alias: string) =>
          `${alias} 的主机密钥和记录的不一致，ssh 拒绝连接。如果那台机器重装过，请用 ssh-keygen -R 删掉旧密钥，再连接一次。`,
        auth: (alias: string) =>
          `${alias} 不接受本服务端的密钥。请把本服务端的公钥加入 ${alias} 的 ~/.ssh/authorized_keys、把密钥加入 ssh-agent，或在机器的 SSH 设置里改用密码登录。`,
        "password-rejected": (_alias: string) =>
          "那台机器拒绝了保存的密码——请在机器的 SSH 设置里重新填写。",
        "password-not-offered": (_alias: string) =>
          "那台机器不接受密码登录——请在机器的 SSH 设置里改用密钥。",
        "key-file": (alias: string) =>
          `为 ${alias} 设置的私钥文件用不了：不存在、读不了，或权限过宽（需要 600）。`,
        "host-not-found": (alias: string) =>
          `找不到 ${alias} 的主机地址，请检查 ssh 配置里的 HostName。`,
        refused: (alias: string) => `${alias} 拒绝了连接：那个地址和端口上没有 ssh 服务。`,
        timeout: (alias: string) =>
          `${alias} 没有响应。请检查地址和端口，以及本服务端能否访问它（VPN、防火墙、跳板机）。`,
        closed: (alias: string) =>
          `与 ${alias} 的连接在登录前被断开：可能是那台机器、跳板机或防火墙断开的。`,
        "ssh-config": (alias: string) =>
          `本服务端的 ssh 配置有错误，ssh 无法用它连接 ${alias}。请改正 ssh 指出的那一行。`,
        other: (alias: string) => `无法经 ssh 登录 ${alias}。`,
      },
      platform: (os: string, arch: string) => `系统：${os} ${arch}。`,
      platformWindows: "Windows：可以安装，但暂时还不能连接。",
      platformUnsupported: "这个系统或架构没有发布版。",
      platformOldGlibc: (glibc: string, need: string) =>
        `这台机器的 glibc 是 ${glibc}，PenguinHarness 自带的 Node 需要 ${need} 或更新：请换一台较新的 Linux 系统。`,
      platformTerminals: (arch: string, glibc: string, need: string) =>
        `系统：Linux ${arch}，glibc ${glibc}。PenguinHarness 可以运行，但终端需要 glibc ${need} 或更新，在这台机器上打不开。`,
      platformMusl:
        "这台机器用的是 musl libc（如 Alpine），PenguinHarness 自带的 Node 需要 glibc：请换一台基于 glibc 的 Linux 系统。",
      toolsPass: "安装所需的工具齐全。",
      toolsNoCurl: "没有 curl：那台机器无法自己下载，安装时本服务端会经 ssh 把发布版送过去。",
      toolsMissing: (tools: string) => `缺少安装所需的工具：${tools}。请在那台机器上装好后再试。`,
      downloadFrom: (version: string, source: "both" | "github" | "oss") =>
        `能从${source === "both" ? " GitHub 和镜像" : source === "github" ? " GitHub " : "镜像"}下载发布版 ${version}。`,
      downloadCarried: (version: string) =>
        `那台机器连不上 GitHub 和镜像，下载不到发布版 ${version}；安装时本服务端会经 ssh 把它送过去（约 95 MB）。`,
      downloadMissing: (version: string) =>
        `发布版 ${version} 还没有这台机器用的安装包（GitHub 和镜像上都没有）。`,
      diskPass: (free: string) => `可用空间 ${free}。`,
      diskTight: (free: string) => `可用空间 ${free}，够装一次，余量不多。`,
      diskLow: (free: string, need: string) => `可用空间只有 ${free}，安装需要约 ${need}。`,
      portFree: (port: number) => `端口 ${port} 空闲。`,
      portOurs: (port: number) => `端口 ${port} 上运行着它的 PenguinHarness 服务。`,
      portTaken: (port: number) =>
        `端口 ${port} 被另一个程序占用。本服务端要在这个端口启动服务，请先释放它。`,
      sshSaid: (words: string) => `ssh：${words}`,
    },
  },

  /** Keyboard shortcuts: the registry's command and group labels (lib/shortcuts/registry.ts). */
  shortcuts: {
    commands: {
      "palette.toggle": "命令面板",
      "sessions.search": "搜索会话",
      "chat.new": "新建对话",
      "find.open": "页内查找",
      "find.all": "在所有区域查找",
      "sidebar.toggle": "显示或隐藏侧栏",
      "dock.toggleRight": "显示或隐藏右侧栏",
      "dock.toggleBottom": "显示或隐藏下侧栏",
      "terminal.toggle": "显示或隐藏终端",
      "terminal.new": "新建终端",
      "terminal.close": "关闭当前终端",
      "editor.save": "保存",
      "graph.search": "在 PR 关系图中搜索",
    },
    groups: {
      general: "通用",
      panels: "面板",
      terminal: "终端",
      editor: "编辑器",
    },
    /** Where a focus-scoped command wins, for the shadowed-conflict hint. */
    scopes: {
      terminal: "终端",
      editor: "编辑器",
    },
    unbound: "未设置",
    /** The recorder button's tooltip — it adds a binding to the command rather than replacing one. */
    rebind: "添加快捷键",
    /** The recorder button's idle face: a chord recorded onto the command joins its existing bindings. */
    addBinding: "添加快捷键…",
    /** Each existing binding's remove button. */
    removeBinding: "删除这个快捷键",
    record: "按下新的快捷键…",
    /** Recording's own keys: Esc leaves the command alone; Backspace clears every one of its bindings. */
    recordHint: "Esc 取消 · Backspace 清空全部绑定",
    needsModifier: "需要配合 Ctrl 或 Alt（macOS 为 ⌘ 或 ⌃），Shift 只能与它们一起使用；或使用 F 键",
    resetRow: "恢复默认",
    resetAll: "全部恢复默认",
    resetAllBody: (n: number): string => `将 ${n} 条快捷键恢复为默认值？`,
    conflictSame: (other: string): string => `与「${other}」使用同一个快捷键，只有排在前面的生效`,
    conflictShadowed: (other: string, surface: string): string =>
      `在${surface}里会被「${other}」抢先`,
    browserReserved: "浏览器保留了这个组合，只在桌面应用里生效",
    browserCommon: "浏览器本身也用这个组合，在浏览器里会取代它的那个功能",
    desktopMenuReserved: "会覆盖桌面应用菜单里使用同一组合的快捷键",
    saveFailed: "快捷键未能保存到账号",
  },

  /** Port forwarding: the dock's Ports panel, and a machine's Ports page. */
  ports: {
    panelTitle: "端口",
    /** The right-hand plug of every cable: this server, where the browser is talking to. */
    here: "本地",
    /** The left-hand plug while the machine's name is not known yet. */
    machine: "机器",
    /** The form's own cable reads "<machine> :[port] ──▶ 本地 :[port]"; these name the two fields. */
    formTitle: "新的转发",
    autoPort: "自动",
    /** A Workspace on this server has nothing to forward. */
    localNote: "此 Workspace 在本服务端上，端口可直接经 localhost 访问。",
    adminOnly: "只有管理员可以转发机器的端口。",
    empty: "还没有转发的端口。",
    remotePort: "远端端口",
    localPort: "本地端口（自动）",
    forward: "转发",
    copyAddress: "复制本地地址",
    open: "在浏览器中打开",
    remove: "删除转发",
    invalidRemotePort: "远端端口须为 1–65535 的整数。",
    invalidLocalPort: "本地端口须为 1024–65535 的整数。",
    /** The status, in the words of whoever carries the forward. */
    statusOnSession: "已加到 ssh 会话上",
    statusPending: "等待 ssh 应答",
    statusNotConnected: "机器未连接——连接后自动生效",
    statusFailed: (detail: string) => `失败：${detail}`,
    /** The form's arrow, which flips the direction; the titles say which way it points now. */
    flipDirection: "切换方向",
    directionIn: "机器 → 本地：把机器上的端口带到本地",
    directionOut: "本地 → 机器：把本地端口送到机器上",
    /** An out forward's machine port, left blank: the same number as ours. */
    samePort: "同号",
    /** A machine's Ports page. */
    machineTitle: (alias: string) => `${alias} 的端口转发`,
    backToMachines: "机器",
    machineEmpty: "这台机器还没有端口转发。在位于它上面的对话里，从「端口」面板添加。",
    /** The verb on a machine's card. */
    verb: "端口",
    verbTitle: "查看这台机器的全部端口转发",
  },

  /** Server-side terminal (the in-app dock and the standalone /terminal page): the terminal module owns this copy. */
  terminal: terminalZh,

  /** The dock surfaces (right / bottom) every side element renders in as a tab. */
  dock: {
    /** The dock header's "+" menu: panels and shells this dock can take a tab for. */
    addTab: "添加面板",
    /** A panel tab's × (its content closes; terminal tabs use terminal.killShell instead). */
    closeTab: "关闭面板",
    /** The dock header's ×: the dock hides, its tabs stay for the next open. */
    hideDock: "收起侧边栏",
    moveToRight: "移到右侧",
    moveToBottom: "移到下方",
    /** Boundary drag handle between a dock and the chat content (double-click resets). */
    resize: "调整面板大小",
    /** The toolbar's two pull-open buttons (aria-expanded carries the open state). */
    rightDock: "右侧栏",
    bottomDock: "下侧栏",
    /** A session-bound panel's body on the draft page, where no Session exists yet. */
    draftEmpty: "发送第一条消息后可用",
    /**
     * The floating launcher on the chat body's right edge while the right dock is hidden.
     * `launcherCaption` is printed under the ball at rest — the same words as the ball's
     * accessible name — gives way to `launcherOpen` while the ball itself is pointed at, and
     * to the pointed-at entry's name while the fan is open.
     */
    launcher: "快捷方式",
    launcherCaption: "快捷方式",
    /** Replaces `launcherCaption` while the pointer or focus is on the ball and no entry is: what the next click does, so the pair swaps with the fan's state. */
    launcherOpen: "打开",
    launcherClose: "关闭",
    /** Appended to the launcher's accessible name while its amber dot shows. */
    launcherPending: "子智能体有待审批",
    /** The fan of entries the launcher opens (its accessible group name). */
    launcherPanels: "快捷方式",
    /** The fan's last entry: puts the launcher away until Appearance settings bring it back. */
    launcherHide: "隐藏悬浮球",
    launcherHiddenToast: "悬浮球已隐藏，可在 设置 › 外观 中重新开启",
    /** A tab whose panel has no definition registered (a plugin's panel before it loads). */
    panelUnavailable: "此面板暂不可用",
  },

  /** The agent browser — the built-in one (desktop app) or the user's own Chrome: its dock panel, toolbar and dialogs. */
  builtinBrowser: {
    panelTitle: "浏览器",
    /** The browser's own tab strip (its accessible name). */
    tabs: "标签页",
    newTab: "新建标签页",
    closeTab: "关闭标签页",
    /** A tab with no title yet — a blank new tab. */
    untitled: "新标签页",
    back: "后退",
    forward: "前进",
    reload: "重新加载",
    stop: "停止加载",
    /** The address bar's accessible name, and its placeholder. */
    address: "地址栏",
    addressPlaceholder: "搜索或输入网址",
    /** The history suggestions under the address bar (their accessible name). */
    suggestions: "历史记录",
    /** The toolbar's overflow menu. */
    more: "更多",
    importAction: "从浏览器导入…",
    clearDataAction: "清除浏览数据…",
    /** Opens the homepage dialog. */
    setHomepageAction: "设置主页…",
    openExternal: "在系统浏览器中打开",
    devTools: "开发者工具",
    /** The toolbar's button to the homepage, beside reload; shown only while one is set. */
    home: "主页",
    /** The toolbar's mark while an agent drives the browser; `action` is one of `actions`. */
    agentBusy: (action: string): string => `智能体正在使用浏览器：${action}`,
    /** A busy tab's tooltip in the strip, after its title. */
    agentBusyTab: "智能体正在使用此标签页",
    actions: {
      navigate: "打开网页",
      scan: "读取页面",
      exec: "运行脚本",
      click: "点击页面",
      type: "输入文字",
      screenshot: "截取屏幕",
      cdp: "发送调试命令",
    },
    /** The panel where the browser cannot run; the title, then why. */
    unavailableTitle: "内置浏览器不可用",
    unavailableDesktop: "内置浏览器只能在 PenguinHarness 桌面应用中使用。",
    unavailableShell: "当前桌面应用版本过旧，请更新后使用内置浏览器。",
    unavailableWindow: "没有可以显示浏览器的应用窗口。",
    /** After the reason, where the server offers Chrome but none is paired: where to pair one. */
    unavailablePairChrome: "要让 Agent 改用你的 Chrome，先在设置 › 浏览器中配对。",
    /** The unavailable built-in panel's way out, where the server offers the user's Chrome. */
    useChrome: "改用系统 Chrome",
    /** A new tab without a homepage: the start page's common sites, and its landmark's name. */
    startPage: {
      label: "常用网站",
      sites: {
        google: "谷歌",
        bing: "必应",
        baidu: "百度",
        github: "GitHub",
        stackoverflow: "Stack Overflow",
        wikipedia: "维基百科",
      } satisfies Record<StartPageSiteId, string>,
    },
    openFailed: (reason: string): string => `无法打开标签页：${reason}`,
    closeFailed: (reason: string): string => `无法关闭标签页：${reason}`,
    /** The overflow menu's backend choice (desktop app): the group's name and its two choices. */
    backendGroup: "浏览器",
    /** The two backends, as Settings › Browser offers them (desktop app). */
    backendBuiltin: "内置",
    backendChrome: "系统 Chrome",
    /** The Chrome surface's menu row: the user's Chrome as the server last said. */
    chromeConnected: (name: string | null): string =>
      name !== null ? `Chrome：已连接 · ${name}` : "Chrome：已连接",
    chromeNotConnected: "Chrome：未连接",
    chromeNotPaired: "尚未配对 Chrome",
    chromeDisabled: "Chrome 连接已关闭",
    /** The status row's action: the pairing dialog, or Settings › Browser once one is paired. */
    connectChrome: "连接你的 Chrome…",
    manageChrome: "管理…",
    /** The toast after a switch, and the one when an agent at work refuses it. */
    switchedToChrome: "Agent 现在使用你的 Chrome",
    switchedToBuiltin: "Agent 现在使用内置浏览器",
    backendHosted: "这台机器上的 Chrome",
    switchedToHosted: "Agent 现在使用这台机器上的 Chrome",
    useHosted: "使用这台机器上的 Chrome",
    hostedPageInput: (title: string): string =>
      title !== "" ? `页面的键盘输入：${title}` : "页面的键盘输入",
    hostedReading: "正在检查浏览器…",
    hostedConnecting: "正在连接页面…",
    hostedReconnecting: "正在重新连接…",
    hostedViewLostTitle: "此页面的画面已中断",
    hostedViewLostBody: "页面仍在那台机器上打开着，但把它显示到这里的连接一直中断。",
    hostedNavFailed: (reason: string): string => `页面没有执行该操作：${reason}`,
    hostedNoTabsTitle: "还没有打开的页面",
    hostedNoTabsBody:
      "Agent 在这台机器的 Chrome 里打开的页面会出现在这里。你看到的就是它看到的，也可以直接点击和输入。",
    hostedNotOfferedTitle: "这台机器上没有浏览器",
    hostedNotOfferedHere: "此服务器不运行自己的 Chrome。",
    hostedNotOfferedMachine:
      "无法向此对话的 Workspace 所在的机器查询浏览器，或者那里的 PenguinHarness 版本过旧。请确认机器已连接并已更新。",
    hostedNotChosenTitle: "这里的 Agent 使用的是另一个浏览器",
    hostedNotChosenBody:
      "切换到这台机器上的 Chrome，即可查看并操作 Agent 在此 Workspace 中打开的页面。",
    hostedNoChromeTitle: "这台机器上没有 Chrome",
    hostedNoChromeBody:
      "请在此 Workspace 所在的机器上安装 Google Chrome 或 Chromium，或由管理员在浏览器设置中指定它的路径。PenguinHarness 不会下载浏览器。",
    hostedLaunchFailedTitle: "这台机器上的 Chrome 没有启动",
    hostedLaunchFailedBody:
      "请在那台机器上处理上面 Chrome 报告的问题（以 root 运行或缺少系统库时它无法启动），然后重试。",
    hostedTryAgain: "重试",
    hostedCheckAgain: "重新检查",
    switchRefused: "Agent 正在使用浏览器，等它完成后再切换",
    switchFailed: (reason: string): string => `无法切换浏览器：${reason}`,
    /** The Chrome surface: in place of the page, a card for a tab that lives in the user's Chrome. */
    chromeTabCard: "此标签页在你的 Chrome 中打开",
    showInChrome: "在 Chrome 中显示",
    chromeNoTabsTitle: "你的 Chrome 里还没有 Agent 的标签页",
    chromeNoTabsBody: "Agent 打开的页面会出现在 Chrome 的 Penguin 标签组里。",
    /** Paired but not connected: the title, which Chrome, and the fold with what to check. */
    chromeDisconnectedTitle: "Chrome 未连接",
    chromeDisconnectedBody: (name: string | null): string =>
      name !== null
        ? `${name} 现在没有连到这台服务器。`
        : "你配对的 Chrome 现在没有连到这台服务器。",
    reconnectHelp: "重新连接帮助",
    reconnectOpen: "打开 Chrome，确认 PenguinHarness Browser 扩展在 chrome://extensions 中已启用。",
    reconnectResume: "点工具栏上的扩展图标；如果显示已暂停，选择「继续」。",
    reconnectPair: "服务器地址变了，或扩展里移除了这台服务器时，需要重新配对。",
    /** The admin's switch is off. */
    chromeDisabledTitle: "Chrome 连接已关闭",
    chromeDisabledBody: "这台服务器的管理员关闭了 Chrome 扩展连接。",
    /** No Chrome paired: the line above the pairing steps the panel shows in its place. */
    chromeUnpairedIntro:
      "安装 PenguinHarness Browser 扩展并完成配对后，Agent 就能在你自己的 Chrome 里打开和操作网页，使用你在 Chrome 中的登录状态。",
    /** The pairing dialog, and the same three steps inline in the panel while no Chrome is paired. */
    pairTitle: "连接你的 Chrome",
    pairStepInstall:
      "安装扩展并把它固定到工具栏。推荐从 Chrome 应用商店安装，Chrome 会自动更新它。",
    pairStore: "打开 Chrome 应用商店",
    /** Under the store link: the zip, for a network that cannot reach the store. */
    pairStepInstallZip:
      "打不开商店时，也可以下载 zip 并解压，在 chrome://extensions 开启「开发者模式」，选择「加载已解压的扩展程序」并选中解压出的文件夹。",
    pairDownload: "下载扩展（zip）",
    pairStepOpen: "点工具栏上的 PenguinHarness Browser 图标，选择「设置」，打开扩展的配对页。",
    pairStepPaste: "把下面的服务器地址和配对码粘贴进去，选择「连接」。",
    pairServer: "服务器地址",
    pairCode: "配对码",
    /** Under the code: one use, until when (a local HH:mm). */
    pairCodeExpiry: (time: string): string => `只能使用一次，${time} 前有效`,
    pairCodeExpired: "配对码已过期",
    pairNewCode: "换一个",
    pairCodeFailed: (reason: string): string => `无法生成配对码：${reason}`,
    pairWaiting: "正在等待 Chrome…",
    pairConnected: "已连接",
    /** The import dialog: copies sign-ins and history from a browser installed on this computer. */
    importTitle: "从浏览器导入",
    importIntro:
      "将系统浏览器的登录状态导入当前 Project，历史记录导入内置浏览器。其他 Project 的登录状态和原浏览器的数据不会改变。",
    importLoading: "正在查找浏览器…",
    importNone: "这台电脑上没有找到可以导入的浏览器。",
    importSourcesFailed: (reason: string): string => `无法读取浏览器列表：${reason}`,
    importSource: "导入来源",
    importWhat: "导入内容",
    importCookies: "Cookie 与登录状态",
    importHistory: "历史记录",
    importDomains: "仅限这些网站",
    importDomainsHint: "用逗号分隔，例如 amazon.com, github.com；留空则导入全部网站",
    importDomainsPlaceholder: "amazon.com, github.com",
    importKeychainNote: "Mac 可能会请求钥匙串访问权限。",
    importRun: "导入",
    importRunning: "正在导入…",
    importDone: "完成",
    importCookiesResult: (c: {
      found: number;
      imported: number;
      skipped: number;
      failed: number;
    }): string =>
      `Cookie：已导入 ${c.imported} / ${c.found}` +
      (c.skipped > 0 ? `，跳过 ${c.skipped}` : "") +
      (c.failed > 0 ? `，失败 ${c.failed}` : ""),
    importHistoryResult: (h: { found: number; imported: number }): string =>
      `历史记录：已导入 ${h.imported} / ${h.found} 条`,
    /** Under the counts: why that many cookies were skipped; `browser` is the source's name. */
    importSkip: ({ reason, count: n }: BuiltinBrowserCookieSkip, browser: string): string => {
      switch (reason) {
        case "app_bound":
          return `${n} 个受 ${browser} 的应用绑定加密保护，只有 ${browser} 自己能读取。`;
        case "dpapi":
          return `${n} 个的密钥 Windows 未能解开。`;
        case "keychain":
          return `${n} 个的密钥钥匙串未放行；在 macOS 询问时选择「允许」，再导入一次。`;
        case "keyring":
          return `${n} 个的密钥未能从桌面密钥环取得。`;
        case "undecryptable":
          return `${n} 个无法解密。`;
        case "partitioned":
          return `${n} 个是只属于某个站点或容器的分区 Cookie。`;
        case "expired":
          return `${n} 个已过期。`;
      }
    },
    /** Anything else the import reports. */
    importNote: (note: BuiltinBrowserImportNote, browser: string): string => {
      const store = (which: "cookies" | "history") =>
        which === "cookies" ? " Cookie 库" : "历史记录";
      switch (note.code) {
        case "no_cookie_store":
          return "这个个人资料没有 Cookie 库。";
        case "no_history":
          return "这个来源没有可导入的历史记录。";
        case "store_busy":
          return `${browser} 正占用它的${store(note.store)}，关闭 ${browser} 后再导入。`;
        case "store_unreadable":
          return `无法读取 ${browser} 的${store(note.store)}。`;
        case "cookies_not_set":
          return (
            `${note.count} 个 Cookie 未能写入内置浏览器` +
            (note.errors.length > 0 ? `：${note.errors.join("；")}` : "。")
          );
      }
    },
    /** The group the user's connected Chrome extension is listed under, and its row's hint. */
    importExtensionGroup: "经 Chrome 扩展",
    importExtensionHint:
      "读取扩展所在的 Chrome 个人资料的 Cookie，导入前要在 Chrome 中选择「允许」。",
    /** The import button while the extension waits for the user's answer in Chrome. */
    importWaitingChrome: "等待 Chrome 确认…",
    /**
     * Windows, a Chrome profile's cookies chosen: why most of them will be skipped, and the way
     * round it the extension's state leaves.
     */
    importAppBoundHint: (route: ImportExtensionRoute): string =>
      route === "not_paired"
        ? "Windows 上 Chrome 的 Cookie 多数只有 Chrome 自己能读取：在「设置 › 浏览器」中连接你的 Chrome 后可经扩展导入，或直接在浏览器面板中登录。"
        : route === "disconnected"
          ? "Windows 上 Chrome 的 Cookie 多数只有 Chrome 自己能读取：让你的 Chrome 连上 PenguinHarness Browser 扩展后可经扩展导入，或直接在浏览器面板中登录。"
          : route === "connected"
            ? "Windows 上 Chrome 的 Cookie 多数只有 Chrome 自己能读取，可改选下方的「经 Chrome 扩展」导入。"
            : "Windows 上 Chrome 的 Cookie 多数只有 Chrome 自己能读取，可直接在浏览器面板中登录。",
    /** After app-bound skips: how to get those cookies, given the extension's state. */
    importAppBoundAdvice: (route: ImportExtensionRoute): string =>
      route === "connected"
        ? "选择「经 Chrome 扩展」再导入一次即可取回它们，也可以直接在浏览器面板中登录。"
        : route === "not_paired"
          ? "在「设置 › 浏览器」中连接你的 Chrome 后，可经扩展导入它们；也可以直接在浏览器面板中登录。"
          : route === "disconnected"
            ? "让你的 Chrome 连上 PenguinHarness Browser 扩展后，可经扩展导入它们；也可以直接在浏览器面板中登录。"
            : "可以直接在浏览器面板中登录这些网站。",
    /** The outcome's way back to the form with the extension chosen. */
    importUseExtension: "经 Chrome 扩展导入",
    importFailed: (reason: string): string => `导入失败：${reason}`,
    /** The clear-browsing-data confirmation. */
    clearTitle: "清除浏览数据",
    clearBody:
      "Cookie、缓存和网站存储仅清除当前 Project 的数据；历史记录会从整个内置浏览器中清除。此操作无法撤销。",
    clearCookies: "Cookie 与登录状态",
    clearCache: "缓存的图片和文件",
    clearStorage: "网站存储的数据",
    clearHistory: "历史记录",
    clearConfirm: "清除",
    clearDone: "已清除浏览数据",
    clearFailed: (reason: string): string => `清除失败：${reason}`,
    /** The homepage dialog: the page new tabs and the Home button open. */
    homepageTitle: "设置主页",
    homepageIntro: "新建标签页和主页按钮会打开这个页面。",
    homepageAddress: "网址",
    homepagePlaceholder: "example.com",
    /** The address field's hint: what an empty field means, else the page the entry opens. */
    homepageHintEmpty: "留空表示不设主页，新建标签页为空白页。",
    homepageHintOpens: (url: string): string => `将打开 ${url}`,
    /** Fills the field with the page on screen. */
    homepageUseCurrent: "使用当前页面",
    /** Empties the field; saving it then removes the homepage. */
    homepageClear: "清除",
    homepageFailed: (reason: string): string => `无法保存主页：${reason}`,
    /** A tab whose page crashed: the panel's notice in its place, with Reload as the action. */
    crashedTitle: "此页面已崩溃",
    /** The notice's body when the page ran out of memory (the system took its memory back). */
    crashedOutOfMemory: "它耗尽了内存。请先关闭不再需要的标签页，再重新加载。",
    crashedBody: "重新加载即可再试一次。",
    /** A crashed tab's tooltip line in the strip, after its title, and its mark's accessible name. */
    crashedTab: "页面已崩溃",
    /**
     * The browser's load, when the server warns about it: the toolbar's mark (its tooltip and
     * accessible name) and the one toast per warning. Sentences joined in the order given here.
     */
    load: {
      memory: (size: string, tabs: number): string =>
        `浏览器正在使用 ${size} 内存（${tabs} 个标签页）。`,
      lowSystemMemory: (percent: number): string => `这台电脑的可用内存不足（剩余 ${percent}%）。`,
      manyTabs: (tabs: number): string => `已打开 ${tabs} 个标签页。`,
      advice: "请关闭不再需要的标签页。",
      /** The sentences above, as one warning. */
      join: (sentences: string[]): string => sentences.join(""),
      /** A heavy tab's tooltip line in the strip, after its title, and its mark's accessible name. */
      heavyTab: (size: string): string => `占用 ${size} 内存`,
    },
  },

  /** Settings › Personal › Browser (the user's agent browser) and Settings › Server › Chrome extension. */
  browserSettings: {
    /** The backend choice; only on the desktop app, which has both. */
    backend: "Agent 使用的浏览器",
    backendInfo:
      "内置浏览器在桌面应用里，有自己的登录状态；系统 Chrome 是你自己的 Chrome，Agent 只操作它打开的标签页和你交给它的标签页。Agent 自己不能切换。",
    paired: "已配对的 Chrome",
    pairedNone: "还没有配对的 Chrome。",
    /** A paired Chrome's line under its name: the extension's version, and when it was last connected. */
    pairedLine: (version: string, seen: string | null): string =>
      seen === null ? `扩展 ${version} · 尚未连接过` : `扩展 ${version} · 最近连接 ${seen}`,
    /** The state dot's accessible name. */
    connected: "已连接",
    notConnected: "未连接",
    revoke: "撤销",
    revokeTitle: "撤销这个 Chrome？",
    revokeBody: (name: string): string =>
      `撤销后，Agent 不能再操作「${name}」，它会立即断开；要再使用它，需要重新配对。`,
    revoked: (name: string): string => `已撤销「${name}」`,
    revokeFailed: (reason: string): string => `无法撤销：${reason}`,
    connectFirst: "连接你的 Chrome",
    connectAnother: "连接另一个 Chrome",
    loadFailed: (reason: string): string => `无法读取已配对的 Chrome：${reason}`,
    disabledNote: "这台服务器的管理员关闭了 Chrome 扩展连接。",
    /** Settings › Server › Chrome extension: the admin's switch, and the question before it goes off. */
    allow: "允许 Chrome 扩展连接",
    offTitle: "关闭 Chrome 扩展连接？",
    offBody:
      "所有用户的扩展会立即断开，整个服务器上的 Agent 都不能再使用 Chrome。配对会保留，重新开启后扩展会自行重连。",
    off: "关闭",
  },

  /** Settings › Personal › Archived chats (features/settings/archived-sessions-section.tsx). */
  archivedSessions: {
    search: "搜索已归档对话",
    /** The two filters' accessible names. */
    sourceFilter: "来源",
    projectFilter: "项目",
    allSources: "全部来源",
    allProjects: "全部项目",
    /** A group's count beside its header. */
    count: (n: number): string => `${n} 条对话`,
    /** A group header's button: choose every Session of the group, loaded or not; and its undo once all of it is chosen. */
    selectAll: "全选",
    deselectAll: "取消全选",
    /** A row's checkbox, named by the conversation's title. */
    select: (title: string): string => `选择「${title}」`,
    selected: (n: number): string => `已选 ${n} 项`,
    clearSelection: "清除选择",
    /** The reveal row under the groups shown: how many groups are still hidden. */
    moreGroups: (n: number): string => `更多分组（${n}）`,
    empty: "没有已归档的对话",
    noMatches: "没有匹配的对话",
    /** The busy glyph's tooltip on a row whose Session is running. */
    running: "运行中",
    loadFailed: (reason: string): string => `无法读取已归档对话：${reason}`,
    actionFailed: (reason: string): string => `操作没有完成：${reason}`,
    /** The confirm before a batch or group delete (a single row uses the chat's own confirm). */
    deleteTitle: (n: number): string => (n === 1 ? "删除对话" : `删除 ${n} 个对话`),
    deleteConfirm: (n: number): string =>
      n === 1
        ? "确定删除这个对话？它的消息与 Trace 将被移除，且不可恢复。"
        : `确定删除这 ${n} 个对话？它们的消息与 Trace 将被移除，且不可恢复。`,
    /** Above the list: machines whose archived chats could not be read this time, by alias. */
    unreachable: (machines: string[]): string =>
      `这些机器暂时连不上，其上的已归档对话未列出：${machines.join("、")}`,
  },

  /** The Trace dock panel (the current conversation's Trace files). */
  tracePanel: {
    empty: "暂无轨迹",
    emptyHint: "该会话还没有产生 Trace 文件",
    loadFailed: "轨迹加载失败",
  },

  dashboard: {
    title: "看板",
    /** The two counts, read beside their numbers: "3 运行中", "1 待查看". */
    running: "运行中",
    pendingReview: "待查看",
    /** The merged row of auto-created temporary Workspaces, as the sidebar groups them. */
    temporaryWorkspaces: "临时工作区",
    empty: "没有正在运行的会话",
    /** The empty state while a machine did not answer: this server has nothing, the rest is unknown. */
    emptyHere: "本机没有正在运行的会话",
    /** The same while this server is the one that did not answer: only the machines that did are known. */
    emptyAnswered: "应答的机器上没有正在运行的会话",
    emptyHint: "有会话正在运行、或自你上次打开后已完成的工作区会显示在这里。",
    loadFailed: "加载失败",
    silentMachines: (n: number) => `${n} 台机器没有应答——那里的会话没有计入。请到机器页面连接它。`,
    /** Tooltip on a row's count: it unfolds into the Sessions it counts. */
    toggleList: "展开或收起这些会话",
  },

  settings: {
    language: "语言",
    languageInfo: "界面语言，可跟随浏览器设置。",
    /** Sidebar user-menu row opening the Settings dialog, and that dialog's title. */
    title: "设置",
    /** Settings › Personal › Browser, and the server page with the admin's Chrome switch. */
    browserTitle: "浏览器",
    chromeExtensionTitle: "Chrome 扩展",
    chromeExtensionInfo:
      "开启时，这台服务器上的每个用户都可以配对自己的 Chrome，让 Agent 在其中操作；关闭时，所有扩展断开，已有的配对保留。",
    /** Settings › Server › Agent API: the admin's switch over every Agent's public API, and the question before it goes off. */
    agentApiTitle: "Agent API",
    agentApiToggle: "允许 Agent API",
    agentApiHint: "关闭后所有 Agent 的 API 请求均被拒绝；各 Agent 的开关、审批模式与密钥保留。",
    agentApiOffTitle: "关闭 Agent API？",
    agentApiOffConfirm:
      "这台服务器上所有 Agent 的 API 会立即拒绝请求，调用它们的外部程序都会失败，直到重新开启。各 Agent 的开关、审批模式与密钥保留。",
    agentApiOff: "关闭",
    /** Sidebar user-menu row, under the settings row, opening the dashboard page. */
    dashboard: "看板",
    /** Rail headings: the viewer's own preferences vs. the whole server's. */
    groupPersonal: "个人",
    groupServer: "服务器",
    /** Personal pages of the settings dialog. */
    profile: "个人资料",
    generalTitle: "通用",
    appearanceTitle: "外观",
    shortcutsTitle: "快捷键",
    /** Settings › Personal › Archived chats, and the "?" beside its heading. */
    archivedTitle: "已归档对话",
    archivedInfo:
      "这里是不在左侧列表里的对话：你归档的，以及由程序开启、你还没有取消归档的（API、定时任务和 penguin run 开启的对话）。归档的对话只显示标题和时间；取消归档后它回到左侧列表，之后的运行也不会再把它移走。",
    /** The Shortcuts page's "?": what follows the platform, where bindings live, and the browser's own claims. */
    shortcutsInfo:
      "快捷键随平台：macOS 用 ⌘，其余平台用 Ctrl。改动即刻生效，本浏览器的其他标签页同步跟随；本账号的其他浏览器与桌面应用在下次加载时取得。按账号并按平台分别保存，Mac 与 Windows 各有一套。浏览器自身保留的组合（如 Ctrl+W / ⌘W）在浏览器标签页里收不到，只在桌面应用里生效；浏览器本身也用的组合（如打印的 Ctrl+P / ⌘P）在浏览器标签页里会取代它的那个功能。两者都在列表中标出。",
    accountTitle: "账户",
    /** Trace import: the two pickers' accessible names, the pick-a-file action, and its outcomes. */
    importTrace: "导入 Trace",
    importTraceInfo:
      "上传从其他部署导出的 .jsonl 轨迹文件，它会成为所选 Agent 的一个会话。目的地的两个部分都在这里选择：导入接口按 Agent 划分——轨迹文件自带的 session_meta 无法指认本机的 Agent，其中的 agent_state 路径属于导出它的那台机器——而 Project 需要明确指定，因为本对话框不显示当前是哪一个，也因此可以导入到当前打开之外的 Project。导出在对话的 Trace 面板中进行。",
    importTraceProject: "导入到 Project",
    importTraceAgent: "导入到 Agent",
    importTracePick: "选择文件",
    importTraceRunning: "导入中…",
    importTraceDone: (target: string) => `轨迹已导入到 ${target}`,
    importTraceTooLarge: "文件超过 14MB 上限。",
    /** Admin-only sub-page (server-global); its explanation is disclosed at the pane heading. */
    proxyTitle: "代理选项",
    proxyInfo:
      "服务器全局设置，保存后立即生效，无需重启。回环地址始终直连。" +
      "「连通性测速」向下方列出的地址各发一次不带凭据的 GET，量的是本服务器出站这一跳：" +
      "对方回了 HTTP 响应即算连通，401、403 同样算——它们说明域名解析、TCP 连接与 TLS 握手都已走通；" +
      "连不通指的是传输本身失败。测的是已保存的设置——只有保存才会重建出站 dispatcher，" +
      "所以测速排在「保存」下方，改过地址要先保存再测。结果先到先出，各自到达即显示。",
    /** The two switches: the server's own outbound traffic / agent command subprocess environments. */
    proxyForApp: "应用程序使用代理",
    proxyForAgent: "Agent 环境使用代理",
    /** The shared explicit proxy address (empty = follow the proxy environment variables). */
    proxyAddress: "代理地址",
    proxyAddressPlaceholder: "留空 = 跟随系统代理",
    /** Under the two switches while the address has unsaved edits: they act on the saved address. */
    saveProxyAddressFirst: "先保存代理地址",
    /** Reachability test: the block's heading, and its button at rest and while probing. */
    proxyProbe: "连通性测速",
    proxyProbeRun: "测速",
    proxyProbeRunning: "测速中…",
    /** A provider answered: the latency IS the result, so this is the only visible text. */
    proxyProbeLatency: (ms: number): string => `${ms} ms`,
    /** The same verdict in words, read out beside the number — a bare figure does not say "reachable". */
    proxyProbeReachableState: "已连通",
    /** Listed but not yet measured: an absence, not a verdict. */
    proxyProbeIdle: "未测试",
    /** A provider did not answer: the transport fault, each naming the state in words. */
    proxyProbeFailure: {
      timeout: "连接超时",
      dns: "域名解析失败",
      refused: "连接被拒绝",
      tls: "TLS 握手失败",
      network: "无法连接",
    },
    /** Admin-only sub-page (server-global). */
    sharingTitle: "分享",
    sharingInfo:
      "把 Agent 的定义（系统配置、提示词、技能、工具、工作流）发布为 GitHub gist，或从 gist 安装。发布需要一个带 gist 权限的 GitHub token，由服务器保存；安装公开 gist 不需要 token。",
    sharingDesc:
      "服务器优先用它所在机器上 gh CLI 的登录身份发布；没有 gh 时才用这个 token。它只写不读，界面只显示是否已配置。",
    githubToken: "GitHub token",
    githubTokenHint:
      "需要 gist 权限（Fine-grained token: Gists → Read and write）。留空并保存不会改动。",
    githubTokenStored: "已配置 token。",
    githubTokenMissing: "尚未配置 token：Agent 可以从 gist 安装，但不能发布。",
    githubTokenReplace: "输入新 token 以替换",
    githubTokenClear: "清除 token",
    /** Admin-only sub-page (server-global): the options loaded plugins declare. */
    pluginsTitle: "插件",
    /** An enum option this machine cannot honour, listed greyed out. */
    pluginOptionUnavailable: (title: string, reason: string) => `${title}（不支持：${reason}）`,
    /** A switch one of whose positions this machine cannot honour, under the switch. */
    pluginPositionUnavailable: (position: string, reason: string) =>
      `本机不支持${position}：${reason}`,
    pluginPositionOn: "开启",
    pluginPositionOff: "关闭",
    pluginsInfo:
      "开关下方是各已装载插件在其包里声明的选项，表单按插件自己的 schema 生成。与插件本身一样是服务器全局的；保存后立即送达插件，无需重启。没有声明选项的插件不会出现在这里。顶部的开关只影响本浏览器在插件页列出哪些插件。",
    /** The page's own switch, above the server's cards: a display preference of this browser. */
    pluginsIncompatibleOnly: "只显示不兼容的插件",
    /** A list field's editor: the row buttons and the add row. */
    pluginListMoveUp: "上移",
    pluginListMoveDown: "下移",
    pluginListRemove: "删除",
    pluginListAdd: "添加",
    /** A secret field with a stored value: submitting it empty keeps the stored one. */
    pluginSecretKeepHint: "留空保持已保存的值不变",
    pluginSecretClear: "清除已存值",
    /** The Plugins settings page's machine picker: each server keeps its own plugin settings. */
    pluginConfigMachine: "机器",
    /** A plugin group's action: it runs once on the picked machine, and only the plugin knows what it does. */
    pluginActionTitle: "执行插件操作",
    pluginActionRun: "执行",
    /** `machine` is the picked machine's name, null for this server. */
    pluginActionConfirm: (action: string, machine: string | null): string =>
      `在${machine === null ? "本机" : ` ${machine} `}上执行「${action}」？它会立即在那台机器上运行，具体做什么由插件决定。`,
    /** Under a number field whose box does not parse; the save is not sent. */
    pluginFieldNotNumber: "必须是数字",
    uploadsTitle: "上传",
    /** The compression switch and the size above which it applies. */
    imageCompression: "压缩大图",
    imageCompressionOverMb: "超过此大小的图片将被压缩（MB）",
    /** Accepted range: read while typing, so it stays under the field. */
    imageCompressionOverMbHint: (min: number, max: number): string => `取值 ${min}–${max} MB`,
    /** What the page governs and what it does not — disclosed at the pane heading. */
    uploadsInfo: (count: number): string =>
      `超过该体积的图片会先在浏览器里缩放并重新编码再上传，从而降低每次翻阅历史、每次恢复会话` +
      `所要付出的体积；小于该体积的图片，以及动图与矢量图，均按原样发送。文件附件不会被改动，` +
      `也没有体积上限——一条消息最多可携带 ${count} 个。`,
    /** The fold holding the fields a settings group marks advanced. */
    pluginAdvanced: "高级选项",
    /** A table cell its row does not let change, beside the lock mark. */
    pluginCellLocked: "已锁定：此行保持这个取值",
    pluginCellOn: "开",
    pluginCellOff: "关",
    /** A table row's drag handle: what it moves, and how. */
    pluginTableMove: (row: string) => `移动 ${row}`,
    pluginTableMoveHint: "拖动，或按上下方向键",
    /** The add button under an extensible table that names none of its own. */
    pluginTableAdd: "添加一行",
    /** After the chosen row's name (the sandbox's default preset): the row choice's title. */
    pluginTableChosenMarker: (title: string) => `（${title}）`,
    /** A table row's "…" button: its accessible name and tooltip. */
    pluginTableRowMenu: (row: string) => `更多操作：${row}`,
    pluginTableRowMenuHint: "更多操作",
    /** The row menu's items: make the row the chosen one, and delete a row an administrator added. */
    pluginTableChoose: "设为默认",
    pluginTableChosen: "已是默认",
    pluginTableDelete: "删除",
    pluginTableDeleteChosen: "请先把其他行设为默认",
    /** One line of a row's "?" that lists its values: a choice column's value, and what it does. */
    pluginTableRowValue: (column: string, value: string, does: string | undefined) =>
      does === undefined ? `${column}：${value}` : `${column}：${value}。${does}`,
    /** Asked when the Sandbox switch is turned on and the machine has no sandbox backend. */
    sandboxBackendPrompt: {
      title: "安装 Agent 运行沙箱后端",
      body: (machine: string, pkgs: readonly string[]) =>
        `${machine} 没有适用于其操作系统的 Agent 运行沙箱后端，新会话暂时无法被封禁。是否把 ${pkgs.join(" 和 ")} 安装到整个服务端、供所有 Project 共用？` +
        (pkgs.length > 1 ? "两者都可用时，使用封禁范围更大的那个。" : ""),
      cost: "安装会重新装载服务器插件，所有 Project 中正在进行的 Agent 运行都会被中止。无论是否安装，开关都保持打开。",
      install: "安装",
      installing: "正在安装…",
      later: "暂不",
      dontAsk: "此机器不再询问",
      noProject: "请先打开一个项目：后端会安装到当前项目。",
    },
    theme: "主题",
    background: {
      title: "背景图片",
      info: "图片会保存在你的账号里，换一个浏览器或在桌面应用登录也能看到。支持 PNG、JPEG、WebP 图片，不超过 20 MB。透明度越高，图片越淡。",
      choose: "选择图片",
      replace: "更换图片",
      remove: "移除",
      loading: "正在读取…",
      preview: "背景预览",
      transparency: "图片透明度",
      mode: "显示方式",
      modes: { cover: "铺满", contain: "适应", tile: "平铺", original: "不缩放" },
      position: "对齐位置",
      positions: {
        "left top": "左上",
        "center top": "顶部",
        "right top": "右上",
        "left center": "左侧",
        "center center": "居中",
        "right center": "右侧",
        "left bottom": "左下",
        "center bottom": "底部",
        "right bottom": "右下",
      },
      fileError: "请选择不超过 20 MB 的 PNG、JPEG 或 WebP 图片。",
      readError: "无法读取这张图片，或处理后仍过大。请换一张较小的图片。",
      storageError: "无法保存背景设置，请检查此浏览器的本地存储空间或权限。",
    },
    themeInfo: "应用的整体风格：布局、线条、字体与动效随之改变，内容与其他设置不受影响。",
    /** Display names of the built-in themes, keyed by their ids. */
    themeNames: { github: "朴素", modern: "白领", geek: "极客", doodle: "卡通" },
    /** The theme row's line while the chosen imported pack's stylesheet has not loaded. */
    themePackFailed: (name: string, shown: string) =>
      `「${name}」的样式没能加载，当前显示「${shown}」。`,
    /** Settings → Appearance, the theme-pack group: every pack this server offers. */
    themePacks: {
      title: "主题包",
      versionLabel: (version: string) => `v${version}`,
      idHint: (id: string) => `id：${id}`,
      /** What a pack builds on: Frost itself, a pack on Frost, a pack on the foundation alone. */
      base: { root: "基准", modern: "基于白领", foundation: "独立" },
      baseHint: {
        root: "其他主题包都建立在白领之上：主题包没有写的令牌与配方，显示的是白领的。",
        modern: "沿用白领的取值与钩子配方，只改它声明的部分。",
        foundation: "白领的取值只为它兜底，不用白领的钩子配方。",
      },
      newerApi: "需要更新的版本",
      newerApiHint: "这个主题包是为更新版本的应用写的，升级之后才能选用。",
      export: "导出",
      exportLabel: (name: string) => `导出主题包「${name}」`,
      remove: "移除",
      removeLabel: (name: string) => `移除主题包「${name}」`,
      importTitle: "导入主题包",
      importHint: "选择 .zip 文件，不超过 16 MB。",
      importPick: "选择文件…",
      importing: "正在导入…",
      adminOnly: "只有管理员可以导入或移除主题包。",
      tooLarge: "主题包不能超过 16 MB。",
      invalid: (where: string, reason: string) => `主题包未通过检查：${where}：${reason}`,
      imported: (name: string) => `已导入「${name}」，可在「主题」中选用。`,
      replaced: (name: string) => `已替换「${name}」。`,
      replaceTitle: (name: string) => `替换已安装的「${name}」？`,
      replaceBody: (name: string) =>
        `替换已安装的「${name}」？服务器上已有同 id 的这个主题包，替换后，选用它的账号都会换上这次导入的版本。`,
      replace: "替换",
      removeTitle: (name: string) => `移除主题包「${name}」？`,
      removeBody: (name: string) =>
        `移除主题包「${name}」？选用它的账号会改用白领；之后再导入同一 id 的主题包，它们会自动换回。`,
      removed: (name: string) => `已移除「${name}」。`,
    },
    colorMode: "明暗",
    colorModeInfo: "应用的明暗外观。",
    themeLight: "浅色",
    themeDark: "深色",
    followSystem: "跟随系统",
    terminalTheme: "终端主题",
    terminalThemeInfo: "终端面板的配色，默认跟随应用主题。",
    followAppTheme: "跟随主题",
    langZh: "中文",
    langEn: "English",
    fontSize: "字号",
    fontSizeInfo: "界面整体字号。",
    textSizeNames: { xs: "特小", s: "小", m: "中", l: "大", xl: "特大" },
    fonts: "字体",
    fontsInfo: "英文与中文各自的字体，默认随主题；代码与等宽文字始终使用主题的等宽字体。",
    fontLatin: "英文",
    fontCjk: "中文",
    fontFollowTheme: "随主题",
    fontSystem: "系统字体",
    accent: "强调色",
    accentInfo:
      "界面强调色。每个主题有自己的一组强调色，换主题后不在新主题里的颜色会暂时按「随主题」显示。",
    launcher: "快捷方式悬浮球",
    launcherInfo:
      "在对话正文右缘浮动的圆形按钮，展开后是工作台各块面板与终端的快捷方式；这里关掉后它就不再出现，展开里的「隐藏悬浮球」同样会关掉它。",
    toolAliases: "工具短名",
    activityDisplayMode: "思考显示方式",
    activityDisplayModeInfo:
      "标准列出每一步，点开可看详情。展开直接显示思考和工具调用的内容。紧凑跟随当前步骤，可前后翻页。",
    activityDisplayStandard: "标准",
    activityDisplayExpanded: "展开",
    activityDisplayCompact: "紧凑",
    toolAliasesInfo:
      "对话里的工具卡片用短名称呼内置工具，read_file 显示为「读取」。其余工具（含 MCP 工具）与轨迹观测始终是工具原本的名字；悬停短名也能看到它。",
    notifications: "任务完成通知",
    notificationsInfo:
      "Task 在窗口失焦或隐藏时结束，弹一条系统通知，点击即回到该 Session。打开这个开关会当场向系统申请通知权限并弹出一条确认通知——系统只问这一次，被拒之后不再询问，只能到系统的通知设置里改回来。",
    notificationsDenied: "系统已拒绝本应用的通知权限。请先在系统的通知设置中允许，再打开这个开关。",
    notificationsDismissed:
      "权限提示被关闭、没有给出答复，通知因此保持关闭。再次打开这个开关可以重新申请。",
    notificationsUnsupported: "当前浏览器不支持系统通知。",
    /** The account wants notifications, but this browser was never granted permission to show them. */
    notificationsNotAllowedHere:
      "你在别处开启了通知，但这个浏览器还不能显示。打开这个开关，在浏览器的提示里点「允许」。",
    /** Desktop shell only: the system-tray icon. Absent in a browser. */
    trayIcon: "托盘图标",
    trayIconInfo:
      "桌面应用运行期间在系统托盘（Windows 通知区、macOS 菜单栏、Linux 托盘）常驻一个图标，点击即可回到窗口，右键可开新会话或退出。默认开启；关掉后图标立即消失，无需重启，此时关闭窗口不再收进托盘：macOS 应用留在 Dock，Windows 与 Linux 关窗即退出。",
    currencyInfo: "价格显示币种；存储始终为美元。",
    changePasswordInfo: "更改当前账号的登录密码。",
    /** Personal company-mode switch (general page) and the admin master switch (its own server page). */
    /** Telemetry master switch (general page, admin only; PRFC-0008). */
    telemetry: "遥测",
    telemetryInfo:
      "可供人类与 Agent 分析的性能数据。打开后，服务端与浏览器把非敏感数据记进内存缓冲，可在统计中心的「性能」面板里查看，也可让 Agent 通过 API 或 CLI 读取。数据不会离开本机，也不会写入磁盘。",
    companyModeTitle: "公司模式",
    companyModePersonal: "公司模式",
    companyModePersonalInfo:
      "关闭只隐藏本人的模式切换，组织照常运转；管理员的总开关在「服务器」分组。",
    companyModeServer: "启用公司模式",
    /** Asked before the master switch goes off (turning it on does not ask). */
    companyModeOffTitle: "关闭公司模式",
    companyModeOff: "关闭",
    companyModeOffBody:
      "关闭公司模式？整个服务器的组织调度器会停止，所有人都打不开组织页面，期间错过的触发在重新打开后也不会补发。磁盘上的组织不受影响。",
    companyModeServerInfo:
      "服务器总开关，缺省关闭，需由管理员在此打开。关闭即停用组织调度器与全部组织路由，并隐藏所有人的模式切换；磁盘上的组织不受影响，重新打开后不会补发错过的触发。内测功能：可能有不稳定的现象，遇到问题请反馈。",
    accentNames: {
      neutral: "随主题",
      forest: "森林绿",
      blue: "蓝",
      green: "绿",
      violet: "紫",
      rose: "红",
      amber: "橙",
      ocean: "海蓝",
      clay: "陶土",
      plum: "梅紫",
      honey: "蜂蜜",
      slate: "石板灰",
      phosphor: "荧光绿",
      cyan: "青",
      magenta: "品红",
      gold: "金",
      cobalt: "钴蓝",
      orange: "橙红",
      marker: "马克笔橙",
      ink: "墨水黑",
      ballpoint: "圆珠笔蓝",
      grass: "草绿",
      crayon: "蜡笔红",
      grape: "葡萄紫",
    } satisfies Record<AccentChoice, string> as Record<string, string>,
  },

  commandPalette: {
    title: "命令面板",
    placeholder: "输入以筛选命令…",
    noResults: "没有匹配的命令",
    /** Footer of the palette; `toggle` is the formatted palette.toggle chord, null while unbound. */
    hint: (toggle: string | null): string =>
      toggle === null ? "↑↓ 选择 · Enter 执行" : `${toggle} 切换 · ↑↓ 选择 · Enter 执行`,
    harnessHistory: "Harness 历史",
    /** Drawn while the completion's sources are still answering the typed session-id prefix. */
    pending: "正在查找会话…",
    newWindow: "新建窗口",
    /** The desktop shell's native actions, offered here because its menu bar stays hidden. */
    installCli: "安装 penguin 命令…",
    checkUpdates: "检查桌面版更新…",
    checkingUpdates: "正在检查更新…",
    openDevTools: "打开开发者工具",
    projectOnGitHub: "在 GitHub 上查看项目",
    newWindow: "新建窗口",
  },
  /** The rescue surface (src/rescue/): the panel a render error leaves, and safe mode. */
  rescue: {
    title: "界面出错了",
    desc: "页面渲染时抛出错误，应用无法继续显示。可以重新加载，或跳过服务端贡献（插件提供的页面等）后重新加载；需要回退 harness 版本时，打开 Harness 历史。",
    reload: "重新加载",
    reloadSafe: "不加载贡献重新加载",
    /** In place of reloadSafe when safe mode is already on. */
    safeNote: "已在安全模式：服务端贡献均已跳过，这个错误来自应用本身。",
    /** `palette` is the formatted palette.toggle chord, null while unbound. */
    paletteHint: (palette: string | null): string =>
      palette === null ? "命令面板仍可使用。" : `按 ${palette} 仍可打开命令面板。`,
    marker: "安全模式：未加载服务端贡献",
    leave: "离开安全模式",
    enterAction: "进入安全模式（不加载服务端贡献）",
    leaveAction: "离开安全模式（重新加载服务端贡献）",
  },
  modelPicker: {
    /** Accessible name of the dialog's provider-group rail. */
    groups: "模型分组",
    /** Footer toggle while models without a key are listed: turns the listing back off. */
    hideModelsWithoutKey: "隐藏未配置 key 的模型",
    /**
     * Footer keyboard legend; `mod` is "⌥" on macOS and "Alt+" elsewhere. Only the two moves a
     * list does not suggest by itself — ↑↓, Enter and Esc go without saying, and the footer
     * shares its line with the key-less toggle.
     */
    hint: (mod: string): string => `←→ 切换分组与列表 · ${mod}1–9 跳到分组`,
  },
  workbenches: {
    title: "工作台",
    count: (n: number) => `${n} 个工作台`,
    open: "打开工作台",
    /** The Agent-wide switch on the Plugins tab's Workbenches sub-page, and what it does. */
    enableAll: "启用工作台",
    enableAllHint:
      "关闭后，这个 Agent 的所有工作台都会停用：对话页和应用中心不再显示它们，页面也打不开。每个工作台的开关、数据和历史版本都会保留，重新打开即恢复原样。",
    /** One workbench's own switch (its accessible name). */
    enableOne: (name: string) => `启用 ${name}`,
    /** The word beside a workbench's own switch, which flips it too. */
    enableLabel: "启用",
    /** Why a workbench's switch is greyed: the Agent-wide one is off. */
    offByAll: "「启用工作台」已关闭，先打开它",
    /** The full-page route of a switched-off workbench. */
    offPage: "这个工作台已关闭。可以在 Agent 设置的「插件 › 工作台」里打开它。",
    noMatches: "没有匹配的智能体。",
    searchAgents: "搜索智能体",

    tabsLabel: "聊天与工作台",
    chatTab: "聊天",
    brokenMark: "当前文件加载失败",
    reload: "重新加载",
    reloading: "加载中…",
    history: "历史",
    loadError: "加载失败",
    loadingHistory: "加载历史…",
    /** The full-page route while it is still finding out which page it should show. */
    loadingPage: "正在打开页面…",
    noHistory: "还没有记录过版本。",
    current: "当前",
    restore: "恢复",
    restoreTitle: "恢复版本",
    /** History holds the versions that loaded, so only edits that never loaded are lost; the state file is data and stays. */
    restoreConfirm: (revision: string) =>
      `恢复到版本 ${revision}？工作台的文件会换成该版本并立即重新加载，数据（state.json）保持不变；从未成功加载过的改动会丢失。`,
    remove: "移除",
    fillApp: "占满应用",
    /** `palette` is the formatted palette.toggle chord, null while unbound. */
    fillAppHint: (palette: string | null): string =>
      palette === null
        ? "让这个页面占满整个应用；打开命令面板可退出"
        : `让这个页面占满整个应用；${palette} 打开命令面板可退出`,
    exitFullPage: "退出全页模式（回到工作台）",
    exitFullPageButton: "退出全屏",
    exitBallTuck: "收起到边缘",
    exitBallShow: "显示退出按钮",
    retryHistory: "重试",
    exitHint: (palette: string | null): string =>
      palette === null ? "打开命令面板可回到工作台。" : `按 ${palette} 打开命令面板可回到工作台。`,
    noSuchPage: "这个工作台不存在或没有页面。",
    removeConfirm: "删除这个工作台及其数据？历史版本将不再列出。",
    removeYes: "确认移除",
    removing: "移除中…",
    removeNo: "取消",
    importTitle: "导入工作台",
    importChatTitle: "推荐：让 Agent 在对话中导入",
    importChatWhy:
      "Agent 会通读来源、审查页面与服务端代码，再把工作台装到该 Agent 上并重新加载，比直接上传更可靠。",
    importSourceLabel: "工作台来源",
    importSourceHint: "支持网页 / GitHub 仓库或目录 / 本地路径 / 其他生态的安装命令 / 一段描述",
    importSourcePlaceholder: "https://…、git 仓库、/path/to/workbench 或一段描述",
    /** Preview placeholder shown in the generated prompt before a source is entered. */
    importSourceToken: "<来源>",
    importPromptLabel: "发送给 Agent 的 Prompt（预览）",
    /** Per-source lead sentence of the generated import prompt; composed with importPromptTail by buildWorkbenchImportPrompt (features/agents/workbench-import.ts). */
    importPromptLead: {
      webUrl: (s: string): string => `请阅读这个网页，并导入其中的工作台：${s}。`,
      repoUrl: (s: string): string =>
        `请获取这个仓库或目录（git clone 或直接抓取），找到其中含 package.json 的工作台目录并导入：${s}。`,
      localPath: (s: string): string => `请直接读取这个本地路径下的工作台文件并导入：${s}。`,
      command: (s: string): string =>
        `这是一条其他生态的安装命令，请不要直接执行：先解读它会安装什么，从对应的仓库或注册表获取相同内容，再作为工作台导入：${s}。`,
      reference: (s: string): string =>
        `请根据这个引用或描述找到对应的来源（仓库、插件市场或文档页），并导入为工作台：${s}。`,
    },
    /** The fixed tail joined after the lead (features/agents/workbench-import.ts): the review step, the package layout and the install target, named by Project and Agent id. */
    importPromptTail: (projectId: string, agentId: string): string =>
      [
        "安装前先完整阅读来源中的每一个文件。工作台的页面在应用内运行，服务端处理器在本服务器上运行，所以要审查它有没有外传数据、运行用不到的命令或访问自身目录之外的内容；发现任何可疑之处就停下来告诉我，不要安装。",
        `确认安全后，按 penguin-plugin Skill 的包布局（package.json 的 penguin.modules、index.ts 与 ui/）整理它，放进 Project「${projectId}」中 Agent「${agentId}」的 agent_state/workbenches/<id>/ 目录（目录名即工作台 id），重新加载并确认加载成功，最后向我说明它做什么、带来哪些页面。`,
      ].join("\n"),
    importCopyPrompt: "复制 Prompt",
    importOpenChat: "打开新对话",
    importUploadTitle: "上传工作台 zip",
    importUploadDesc:
      "zip 根目录为 package.json，或仅含一个内含它的顶层目录（目录名即工作台 id）；不含 state.json、隐藏文件与 node_modules。",
    importUploadAction: "选择 zip 文件",
    importUploading: "上传中…",
    importDoneToast: "工作台已导入",
    importOverwriteTitle: "覆盖已有工作台",
    importOverwriteBody: (name: string): string =>
      `工作台「${name}」已存在，覆盖将替换其源码；数据（state.json）保留。加载成功过的版本仍可从历史恢复，从未加载成功的本地改动会丢失。确认继续？`,
    /** An import whose files were written but did not load: the load's own error follows. */
    importLoadFailedToast: (error: string): string => `工作台已导入，但加载失败：${error}`,
    importOverwriteAction: "覆盖导入",
    /** The row's More menu: downloads the workbench's source as a zip. */
    exportWorkbench: "打包导出",
    /** Whether the workbench has a shortcut in the App Center: the words beside the row's switch (which flip it too), its accessible name with the title, and the More menu's checkable row. */
    showInAppCenter: "展示到应用中心",
    /** The switch's words' tooltip: what showing in the App Center means, and what the switch writes. */
    showInAppCenterHint:
      "打开后，这个工作台会作为一个应用出现在「应用中心」页面：Project 的每个成员都能在那里看到它的图标，点一下即可打开使用，不必先进入对话。关闭只是把入口从应用中心撤下，工作台本身、它的数据与历史版本都不受影响。拨动开关会改写工作台 package.json 中的 penguin.appCenter.show，并记为一个版本。",
    /** The More menu's checkable row: whether the workbench is listed in its Agent's sidebar (a marker the installation keeps, shared by every member). */
    showInSidebar: "展示到侧边栏",
    /** The row's text button: opens the workbench beside a new chat. */
    openAction: "打开",
    /** The row's "⋯" button, which holds its other actions. */
    more: "更多",
    /** The More menu's row that lists the recorded versions. */
    historyAction: "历史版本",
    /** The full page's way out when it was opened from the App Center. */
    exitToAppCenter: "退出全页模式（回到应用中心）",
  },
  appCenter: {
    title: "应用中心",
    loading: "加载中…",
    emptyTitle: "应用中心还是空的",
    empty:
      "Workbench 是由 Agent 托管、嵌在对话旁的页面，也可以整页打开。Agent 创建的 Workbench 加载后就会出现在这里；不想在这里看到的，可在 Agent 设置的工作台行关掉「展示到应用中心」。",
    /** A tile whose current files failed to load: it still opens, and its menu shows the error. */
    broken: "加载失败",
    /** A tile whose app is still being built: it opens once the build is done. */
    building: "构建中",
    /** A tile's hint: its whole title and the Agent that owns it. */
    tileTip: (title: string, agent: string) => `${title}，来自 ${agent}`,
    buildingTip: (title: string, agent: string) =>
      `${title}，来自 ${agent}。构建中，完成后即可打开`,
    failedTip: (title: string, agent: string) =>
      `${title}，来自 ${agent}。加载失败，菜单中可查看错误`,
    /** A tile's accessible name: the title it shows, then its Agent and, when it has one, its state. */
    tileName: (title: string, agent: string, state: string | null) =>
      state === null ? `${title}，${agent}` : `${title}，${agent}，${state}`,
    folderTip: (name: string, count: number) => `${name}，${count} 个应用`,
    folderName: (name: string, count: number) => `${name}，分组，${count} 个应用`,
    /** The name a new folder is given: two tiles dropped together, or the dialog's starting name. */
    newFolder: "新建分组",
    /** The page header's button that opens the new-folder dialog. */
    newFolderAction: "新建分组",
    menu: {
      open: "打开",
      openFullScreen: "全屏打开",
      moveTo: "移动到…",
      moveForward: "向前移动",
      moveBackward: "向后移动",
      removeFromFolder: "移出分组",
      removeFromAppCenter: "从应用中心移除",
      viewInSettings: "在 Agent 设置中查看",
      showError: "查看错误",
      rename: "重命名",
      dissolve: "解散分组",
      restoreDefault: "恢复默认排列",
      /** Opens the new-folder dialog: the empty space's first row, and the first row of "Move to…". */
      newFolder: "新建分组…",
      /** The first row of the "Move to…" page, back to the menu. */
      back: "返回",
      /** "Move to…": the folders it can join, then the apps it can make a new folder with. */
      toFolders: "移入分组",
      newFolderWith: "与其组成新分组",
    },
    restoreTitle: "恢复默认排列",
    restoreBody: "应用中心将回到默认顺序：你的排序与分组都会清除，应用本身不受影响。",
    restoreConfirm: "恢复默认",
    renameTitle: "重命名分组",
    folderNameLabel: "分组名称",
    folderNameHint: "最多 40 个字符",
    /** The new-folder dialog: a name, and the apps to put in it. */
    newFolderTitle: "新建分组",
    newFolderApps: "放入的应用",
    /** An app already in a folder: picking it takes it out of that one. */
    newFolderInFolder: (name: string) => `在「${name}」中，选中后移入新分组`,
    newFolderCreate: "创建",
    errorTitle: (title: string) => `${title} 加载失败`,
    /** A failed tile with no recorded message (an older status file). */
    errorUnknown: "没有记录错误信息。打开应用可查看它的加载状态。",
    /** The windowed app's title bar. */
    windowClose: "关闭，回到应用中心",
    windowFullScreen: "全屏打开",
    /** Machines whose apps could not be read just now: what they last showed stays on the grid. */
    machinesOffline: (names: string) => `暂时无法连接：${names}。已缓存的内容仍可查看。`,
    aiCreateTitle: "用 AI 创建应用",
    aiCreateDescription: "选定的 Agent 会做一个 Workbench，并让它出现在应用中心。",
    aiCreatePlaceholder: "描述你想要的应用，例如：一个记录每日待办的看板",
    /** The fixed instruction after the user's draft: a Workbench of the Agent's own, shown here. */
    aiCreateTail:
      "请把它做成你自己的 Workbench（工作台页面），不要另建独立项目：先按 web-design Skill 定下界面，再按 penguin-plugin Skill 编写并检查加载结果；在它的 package.json 中设置 penguin.appCenter.show 为 true，让它出现在应用中心。完成后告诉我它的名称。",
    aiCreateExamples: {
      board: {
        label: "每日待办看板",
        description: "按状态分列的卡片，可新增、拖动与删除",
        prompt:
          "做一个每日待办看板：按「待办 / 进行中 / 已完成」三列放卡片，可以新增、拖动和删除，数据保存在工作台里。",
      },
      digest: {
        label: "网页摘要",
        description: "粘贴链接，由 Agent 读完给出要点",
        prompt:
          "做一个网页摘要工具：我粘贴一个链接，Agent 读完后给出三行摘要和要点，历史记录按时间倒序列出。",
      },
      expenses: {
        label: "报销登记",
        description: "表单、按月汇总与导出",
        prompt: "做一个报销登记工具：填写日期、金额、类别和备注，按月汇总，可以导出 CSV。",
      },
    },
  },
  harnessHistory: {
    title: "Harness 历史",
    pageDesc:
      "这台服务器通过热更新提交过的每个 harness 版本，最新在前，以及每次推送在模块树与接口上改了什么。",
    loading: "加载中…",
    empty: "还没有向这台服务器推送过 harness。",
    current: "当前",
    noProvenance: "（未记录来源）",
    pushedAt: "提交时间",
    bundles: "Bundle",
    table: "接口表",
    tableCounts: (nodes: number, interfaces: number, types: number) =>
      `${nodes} 个节点 · ${interfaces} 个接口 · ${types} 个类型`,
    noTable: "这次推送没有携带接口表。",
    noTableShort: "无表",
    changesSince: (previous: string) => `相对 ${previous} 的变化`,
    changesFirst: "变化（首个记录的表）",
    noChanges: "接口与树没有变化。",
    nodes: (n: number) => `节点（${n}）`,
    interfaces: (n: number) => `接口（${n}）`,
    typesSummary: (added: number, removed: number, changed: number) =>
      `数据类型：新增 ${added}，移除 ${removed}，变化 ${changed}`,
    change: { added: "新增", removed: "移除", changed: "变化" },
    rollback: "回滚到这个版本",
    rollbackConfirm: "把这个版本推回去并立即切换？",
    rollbackYes: "回滚",
    rollbackPushing: "推送中……到达后服务器会切换。",
    rollbackTimeout: "服务器没有及时报告切换；请查看历史。",
    notKept: "这个版本的产物没有保留，无法推回。",
    viewChanges: "变化",
    viewTree: "模块树",
    kind: { group: "组", module: "模块", component: "组件" },
    expand: "展开",
    collapse: "收起",
    extensionSlot: "+ 扩展模块",
    ownProvision: "自身",
    pickNode: "选一个节点，查看它需要和提供什么。",
    requires: "requires",
    provides: "provides",
    contributes: "contributes",
    children: "children",
    exports: "exports",
    methods: "方法",
    fields: "字段",
    slots: "槽位",
  },
  /** The App info dialog, opened from the avatar menu: identity, links, update, release notes, credits. */
  appInfo: {
    title: "应用信息",
    /** The avatar-menu row. */
    menuEntry: "应用信息",
    /** The muted labels before the two addresses the identity block links to. */
    homepage: "主页",
    repository: "GitHub",
    /** Read after a link out of the app: the glyph that shows it is decorative. */
    opensInNewTab: "在新标签页中打开",
    releaseNotes: "更新日志",
    /** The fold under the newest release note, holding the rest; `n` = how many. */
    earlierVersions: (n: number) => `更早的版本（${n}）`,
    /** Pill on the release-notes entry of the running version. */
    current: "当前版本",
    credits: "版权信息",
    copyright: "© 2026 Prism Shadow · 基于 Apache-2.0 协议开源",
    /** Disclosure row that expands the font and icon credits. */
    licenses: "字体与图标许可",
    // —— the credit lists: the bundled fonts and the icon families, each with its licence ——
    creditsThemes: "用于",
    creditsNoTheme: "没有主题默认使用",
    creditsLicense: "许可",
    creditsSource: "来源",
    creditsLicenseText: "许可全文",
    creditsFonts: "字体",
    creditsIcons: "图标",
  },
  /**
   * The software-update flow (lib/update-flow.ts): the App info dialog's update section for
   * both the server release and the desktop client, the account-menu row's status line, the
   * version-line badge, and the toasts for outcomes that land while the dialog is closed. Null
   * version = the backend named none.
   */
  update: {
    /** Version-line date label (owner-specified wording); `date` is formatMonthDay output. */
    lastUpdated: (date: string) => `最近更新日期 ${date}`,
    /** The version line's superscript (owner-specified wording), a button into the App info dialog; the other two follow the flow. */
    newVersionBadge: "有新版本可用",
    badgeDownloading: "正在下载更新",
    badgeReady: "重启以更新",
    /** A release offered: the row's status line and the avatar badges' sentence. */
    newVersion: (v: string) => `新版本 v${v} 可用`,
    /** A release downloaded / installed and waiting for the restart: the row's status line and the badges' sentence. */
    restartToUpdate: (v: string | null) => (v !== null ? `重启以更新到 v${v}` : "重启以完成更新"),
    /** The combined wording for an anchor covering several update trails at once. */
    updatesAvailable: "有可用更新",
    /** The update section's button that forces a fresh check. */
    checkNow: "检查更新",
    // —— the account-menu row's status line ——
    checking: "检查中…",
    rowDownloading: (v: string | null, percent: number | null) =>
      `正在下载${v !== null ? ` v${v}` : "更新"}${percent !== null ? ` ${percent}%` : "…"}`,
    rowRestarting: "正在重启…",
    // —— the App info dialog's update section ——
    title: "软件更新",
    unresponsiveHint: "如果自动更新无响应，请手动重启或者从官网下载安装包重新安装。",
    checkingBody: "正在检查更新…",
    /** Nothing is known yet: no check has answered since the page loaded. */
    notChecked: "尚未检查更新",
    upToDate: "已是最新版本",
    checkFailed: "检查更新失败，请稍后重试",
    checkDisabled: "更新检查已关闭（PENGUIN_UPDATE_CHECK=off）",
    releaseNotes: "更新说明",
    openReleases: "打开 Releases 页面",
    /** What "download and update" does, per backend. */
    availableBodyRelease:
      "将下载最新版本并安装到服务器上的安装目录（数据目录不受影响）。下载期间可以关闭本窗口，安装完成后重启服务即可生效。",
    availableBodyClient:
      "将下载新版本。下载期间可以关闭本窗口继续使用，下载完成后重启应用即可完成更新。",
    /** Shown to non-admins in place of the body above (they can read the notes but cannot run the update). */
    adminOnly: "只有管理员可以在这里执行更新。",
    downloadAndInstall: "下载并更新",
    downloading: (v: string | null) => (v !== null ? `正在下载 v${v}…` : "正在下载更新…"),
    /** The progress bar's accessible name. */
    downloadProgress: "下载进度",
    /** The server job's stages, shown under the bar while it carries no percentage. */
    phaseResolving: "正在获取版本信息…",
    phaseDownloading: "正在下载安装包…",
    phaseInstalling: "正在校验并安装…",
    ready: (v: string | null) => (v !== null ? `v${v} 已就绪` : "更新已就绪"),
    readyBodyRelease: "重启服务即可运行新版本，正在运行的任务会被打断；服务回来后页面会自动刷新。",
    /** Mirrors the shell's native restart prompt: the interruption warning must not disappear on the web path. */
    readyBodyClient: "PenguinHarness 将重启以完成更新，正在运行的任务会被打断。",
    /** Nothing supervises the server process (not started through penguin web / penguin server), so the restart is the user's. */
    readyBodyManual:
      "新版本已安装。当前服务不是由 penguin web 或 penguin server 托管，无法从这里重启：请在终端重新运行 penguin web（或 penguin server）。",
    /** The shell was asked to restart into the downloaded build and this window is still here. */
    readyBodyManualClient:
      "PenguinHarness 没有重启，更新尚未完成。请重试，或退出 PenguinHarness 后重新打开。",
    restartNow: "重启并更新",
    restarting: "正在重启…",
    restartingBodyRelease: "服务回来后页面会自动刷新。",
    restartingBodyClient: "应用即将重启。",
    failed: "更新失败",
    retry: "重试",
    /** Why this install cannot update itself. */
    unsupportedDev: "开发运行不支持自更新",
    unsupportedNonAppImage: "Linux 上只有 AppImage 版本支持自更新——包安装请通过包管理器更新",
    unsupportedNotViaCli: "当前服务不是通过 penguin web 或 penguin server 启动的，无法从这里更新",
    unsupportedCli: "当前安装方式不支持在线更新",
    // —— toasts: outcomes that land while the dialog is closed ——
    foundNew: (v: string) => `发现新版本 v${v}，打开应用信息即可下载`,
    foundNewUnnamed: "发现新版本，打开应用信息即可下载",
    readyToast: (v: string | null) =>
      v !== null ? `v${v} 已就绪，可重启更新` : "更新已就绪，可重启更新",
    failedToast: "更新失败，打开应用信息查看详情",
    unsupportedToast: "当前安装方式不支持在线更新",
    /** The shell's own updater failure text — a failed download or signature check, not only a failed lookup. */
    clientUpdateFailed: (detail: string) => `客户端更新失败：${detail}`,
    /** A download / restart request failed before the backend could act; `detail` is apiErrorText output. */
    requestFailed: (detail: string) => `无法执行更新操作：${detail}`,
    restartTimedOut: "服务迟迟没有回来，请查看终端里 penguin web 的输出后手动刷新页面",
    restartTimedOutClient: "PenguinHarness 没有重启，打开应用信息重试",
  },

  /**
   * The four DISMISSIBLE badge trails (Agents / Skill library / model library / cost center),
   * the controls that clear them and the control that acts on all of one at once. The tooltip
   * sentences below are what each dot says; the page notice restates the same count in its own
   * `changes*` wording, since a block that can act needs to say what it would act on.
   */
  todo: {
    pluginUpdates: (n: number) => `${n} 个插件有更新`,
    presetUpdates: (n: number) => `${n} 个新预置模型可同步`,
    unexpectedErrors: (n: number) => `${n} 条未预期错误`,
    /** Combined anchor whose trails are not all updates — an unexpected error is not one. */
    pending: "有待处理事项",
    /** Clears an update the user has decided not to take now (a later one raises the badge again). */
    dismiss: "忽略",
    /** The cost center's wording: nothing is being updated there, the errors are simply read. */
    markRead: "标记为已读",

    // —— The page notice's own line and its bulk action (the UI package's TodoNotice) ——

    /** The notice line on the trails whose objects are upgraded in place (Agents, Plugins). */
    changesUpgradable: (updated: number): string => `检测到变更：${updated} 个可升级`,
    /** Updates every object the notice counts, behind the page's own confirmation. */
    updateNow: "现在升级",
    /** Heading of the confirmation's list of exactly what the batch would write to. */
    willTouch: "将影响以下对象：",
    /** Bulk kernel update confirmation; the body reuses agent.kernelUpdateConfirmBody verbatim. */
    agentsConfirmTitle: (n: number): string => `更新 ${n} 个 Agent 的内核`,
    /** Bulk plugin update confirmation. Same warning as the per-plugin confirm, with no single subject. */
    pluginsConfirmTitle: (n: number): string => `更新 ${n} 个插件`,
    pluginsConfirmBody:
      "更新会把库内当前副本重装到各 Agent，覆盖其已安装的技能与钩子文件——本地改动会丢失，如有需要请先导出备份。",
    /** Confirmation of adding the new presets; the body reuses models.syncNewPresetsHint verbatim. */
    modelsConfirmTitle: (n: number): string => `补入 ${n} 个新预置模型`,
    /** Every target of the batch was written. Counted in Agents: both pages that use this
     * send one request per Agent, and the partial-failure line below names Agents too. */
    bulkDone: (ok: number): string => `已更新 ${ok} 个 Agent`,
    /** Some targets were written and some were not — the failed ones are named, never just counted. */
    bulkPartial: (ok: number, failed: string): string =>
      `已更新 ${ok} 个 Agent；以下未成功：${failed}`,
    /** Separator between named targets in the two strings above. */
    listSeparator: "、",
  },

  /** Task-completion notifications (window unfocused; opt-in, see lib/notification-pref). */
  notify: {
    enabledTitle: "系统通知已开启",
    enabledBody: "当窗口在后台时，Task 完成会通过这里通知你。",
    taskCompleteTitle: "任务完成",
    /** `session` is the Session title (defaultSessionTitle when unnamed). */
    taskCompleteBody: (session: string): string => `「${session}」已完成，点击查看`,
  },

  /**
   * The find bar (components/find/find-bar.tsx) and the searchable regions it queries
   * (lib/find-dom.ts). A region's name is both a result row's tag and the subject of the scope
   * button (`scopeThisRegion`).
   */
  find: {
    placeholder: "在当前区域查找…",
    next: "下一个",
    prev: "上一个",
    close: "关闭",
    caseSensitive: "区分大小写",
    /** Counter line when the query matches nothing. */
    noResults: "无结果",
    regionConversation: "对话",
    regionSubagent: "子会话",
    regionSessions: "会话列表",
    regionFiles: "文件",
    /** Scope button while the search is limited to one region: widen it to everything on screen. */
    scopeAll: "所有区域",
    /** Scope button while searching everything: narrow it back to `region`. */
    scopeThisRegion: (region: string): string => `仅在${region}中`,
    /** The region's own notice that it holds content this search could not reach. */
    loadMore: "更早的内容尚未加载",
    loadMoreAction: "加载并继续搜索",
    /** `count` hits past the rows the result list shows. */
    moreRows: (count: number): string => `另有 ${count} 条未显示`,
    /** Name of the aggregated result list (read out when it is announced). */
    resultsLabel: "查找结果",
    /** The Markdown reader's outline: its rail's title and the button that opens it. */
    outline: "目录",
    /** The Markdown reader's find button, and its find box's placeholder. */
    inDocument: "在文档中查找",
    documentPlaceholder: "在文档中查找…",
  },

  /**
   * The date and time pickers' own words (the shared UI package's DateField, TimeField,
   * DateTimeField and DateRangeField), handed to it by lib/ui-strings.ts. `locale` is what the
   * pickers write dates and times in and whose week and clock they follow.
   */
  datePicker: {
    locale: "zh-CN",
    pickDate: "选择日期",
    pickTime: "选择时间",
    pickDateTime: "选择日期和时间",
    pickRange: "选择日期范围",
    /** A field's accessible name: its title with what it shows. */
    fieldName: (label: string, shown: string): string => `${label}：${shown}`,
    today: "今天",
    clear: "清除",
    previousMonth: "上个月",
    nextMonth: "下个月",
    month: "月份",
    year: "年份",
    hour: "小时",
    minute: "分钟",
    dayPeriod: "上午/下午",
    /** The row under a date-and-time calendar, whose pill opens the time wheels. */
    time: "时间",
    /** Read out once a range's first end is picked. */
    pickEnd: "请选择结束日期",
    /** A range headline's two ends while they are not picked. */
    startDate: "开始日期",
    endDate: "结束日期",
    /** A range picker's two actions: nothing is written until the second. */
    cancel: "取消",
    confirm: "确定",
    /** What joins a span's two dates (2026年11月1日-2026年11月16日). */
    rangeSeparator: "-",
    /** Closes a time or date-and-time picker, whose panel stays open while it is used. */
    done: "完成",
  },

  common: {
    save: "保存",
    cancel: "取消",
    close: "关闭",
    create: "创建",
    delete: "删除",
    edit: "编辑",
    settings: "设置",
    confirm: "确认",
    /** Sole button of a dialog that only informs: it has nothing to confirm or cancel, so the label acknowledges rather than agrees (and does not repeat the header X's "close"). */
    gotIt: "知道了",
    loading: "加载中…",
    saved: "已保存",
    saving: "保存中…",
    /** Clicking save with nothing changed: an info toast instead of a silent no-op. */
    noChangesToSave: "当前没有需要保存的修改",
    /** Confirm-before-save dialog shared by the settings forms (writes go to server-side config files). */
    confirmSaveTitle: "保存修改",
    confirmSaveBody: "确定保存这些修改吗？修改将写入服务器上的配置文件。",
    /**
     * The one prompt every way of leaving a form with unsaved edits shows (the shared UI
     * package's UnsavedChangesHost): its accessible name, the question, the danger button that
     * discards and leaves, and the button that stays with the edits.
     */
    discardTitle: "放弃未保存的修改",
    discardBody: "放弃未保存的修改？未保存的内容将丢失。",
    discard: "放弃修改",
    keepEditing: "继续编辑",
    /** A page form's button beside Save: puts every field back to what is stored, without asking. */
    reset: "重置",
    none: "（无）",
    retry: "重试",
    unknownError: "请求失败，请稍后重试",
    requiredField: "此项必填",
    /** A menu row that copies what it acts on (the conversation's selection menu); the confirmation is `copied`. */
    copy: "复制",
    copied: "已复制",
    /** Accessible name of the circled "?" that discloses a section or field explanation. */
    moreInfo: "说明",
    /** The same, named for what it explains — so the trigger never repeats the heading it sits in. */
    moreInfoAbout: (subject: string) => `说明：${subject}`,
    /** The toast stack's name as a live region (the shared UI package's `Toaster`). */
    notifications: "通知",
    /** Read after a toast's text: pressing the toast dismisses it. */
    dismiss: "关闭",
    /** A pager's two steps, as their names and tooltips (the shared UI package's `Pager`). */
    previousPage: "上一页",
    nextPage: "下一页",
    /** The handles on a resizable dialog's side and bottom borders (the shared UI package's `PagedDialog`). */
    resizeWidth: "调整宽度",
    resizeHeight: "调整高度",
    name: "名称",
    username: "用户名",
    role: "角色",
    actions: "操作",
    created: "创建时间",
    cost: "成本",
    time: "时间",
  },

  /**
   * The id field every create dialog with a semantic id wears (features/semantic-id): a Project's,
   * an Agent's, a Benchmark's, an organization's and a channel's.
   */
  semanticId: {
    /**
     * The id field's generate button — its label says who proposes the id, its tooltip says
     * what the proposal is derived from — and the clause the hint appends for it. The clause
     * carries its own leading separator: what joins two clauses is punctuation, and
     * punctuation belongs to the language.
     */
    generateIdLabel: "用 AI 生成",
    generateId: "从名称生成 ID",
    idGenerateHint: "；也可以从显示名生成",
    /** What the field says about the id a proposal just filled in (see id-suggest-notice.ts). */
    idSuggest: {
      /** Under an id transliterated from the name: quiet, because nothing went wrong. */
      fromName: "按名称转写生成",
      /** Under a placeholder id: it names nothing, so it says why and asks for a real name. */
      placeholder: (reason: string): string =>
        `模型没有给出可用的 ID（${reason}），已填入占位 ID，请改成有含义的英文名`,
      /**
       * Why the proposal fell through, keyed by the server's reason code: one phrase for every
       * code the contract declares and no other, held by the `satisfies` (and the English
       * dictionary by `Strings`).
       */
      reasons: {
        no_default_model: "未配置默认模型",
        model_failed: "模型调用失败",
        unusable_answer: "模型回答不可用",
        no_ascii: "名称里没有可转写的英文",
      } satisfies Record<SemanticIdSuggestReason, string>,
      /** A reason a newer server named and this build does not know. */
      reasonUnknown: "原因未知",
    },
  },

  auth: {
    usernameHint: "2~32 位：小写字母开头，仅小写字母、数字与下划线",
    password: "密码",
    passwordHint: "至少 8 个字符",
    showPassword: "显示密码",
    hidePassword: "隐藏密码",
    login: "登录",
    logout: "登出",
    /** The sign-out confirmation: dialog name and body. */
    logoutConfirmTitle: "登出？",
    logoutConfirmBody: "将退出当前账号并回到登录页；进行中的对话会在服务端继续运行。",
    admin: "管理员",
    defaultAdminNote:
      "首次使用请打开服务端启动输出中的首次登录链接，认领内置管理员 admin 并设置密码。这里没有可输入的初始密码",
    /** Login footer line 2: the offline rescue for a forgotten admin password (other users ask the admin instead). */
    forgotAdminNote:
      "忘记管理员密码时，停止服务后执行 penguin server reset-admin-password；再次启动时会打印新的首次登录链接，打开它即可设置新密码",
    /** Dialog raised over the login form when the server refused a sign-in link (spent, expired, or never valid). */
    claimFailedTitle: "登录链接已失效",
    /** Desktop deployment: the shell mints a fresh link every time it starts, so restarting it is the way back in. */
    claimFailedDesktop:
      "这个一次性登录链接已被使用或已失效。重启 PenguinHarness 桌面应用即可生成新的登录链接并自动登录；也可以在下方用账号密码登录。",
    /** Everywhere else: nobody at this browser can mint a link, so the way in is the form below or whoever runs the server. */
    claimFailedServer:
      "首次登录链接在服务端设置密码后即失效，重启服务端也会换发新的链接。请在下方用账号密码登录，或向管理员索取新的登录链接。",
  },

  /**
   * The Profile page of Settings, and the avatar/nickname it writes. Visible in every
   * session, the desktop shell's own window included: a profile needs no password to change.
   */
  profile: {
    /** Avatar row: its label, and the two actions beside the preview. */
    avatar: "头像",
    /** Disclosed by the "?" beside that label: when a picked image takes effect. */
    avatarInfo:
      "选择图片后立即生效，无需另行保存；旁边的昵称是输入的文本，因此保留了自己的保存按钮。",
    cropAvatar: "裁剪头像",
    cropAvatarHint: "拖动调整位置，滚轮或滑块缩放",
    cropZoom: "缩放",
    useAvatar: "使用",
    changeAvatar: "更换头像",
    /**
     * Shared label of the two buttons that put a field back to what an account with nothing set
     * shows: the letter tile for the avatar, the username for the nickname. Neither deletes
     * anything the app cannot draw again, which is why it does not say "remove".
     */
    restoreDefault: "恢复默认",
    /** The same, named for what it restores: two of these sit on one page. */
    restoreDefaultOf: (subject: string) => `恢复默认：${subject}`,
    /** Asked before the avatar's restore: the uploaded picture is deleted, unlike the nickname's. */
    avatarResetConfirm: "恢复默认头像？已上传的图片会从服务器删除，想再用需要重新上传。",
    /** The picked image could not be brought under the size limit even as JPEG. */
    avatarTooLarge: "图片过大，请换一张尺寸更小的图片。",
    /** The picked file could not be decoded as an image at all. */
    avatarUnreadable: "无法读取这张图片，请换一个文件。",
    /** Nickname row: the field, and its length and blank-clears rule, disclosed by the "?" (user decision, 2026-10-03). */
    displayName: "昵称",
    displayNameInfo: "1–32 个字符，留空即清除",
    displayNamePlaceholder: "留空则显示用户名",
  },

  account: {
    changePassword: "修改密码",
    oldPassword: "当前密码",
    oldPasswordHint: "当前账号登录所用的密码——先校验它，新密码才会生效",
    newPassword: "新密码",
    confirmPassword: "确认新密码",
    passwordMismatch: "两次输入的新密码不一致",
    initialPasswordBanner: "当前账号正在使用初始密码，建议尽快修改",
    changeNow: "去修改",
  },

  admin: {
    users: "用户管理",
    roleAdmin: "管理员",
    roleUser: "用户",
    createUser: "新增用户",
    initialPassword: "初始密码",
    initialPasswordFlag: "初始密码",
    defaultProjectNote: (id: string): string => `将自动创建默认 Project：${id}`,
    resetPassword: "重置密码",
    resetPasswordTitle: (u: string): string => `重置 ${u} 的密码`,
    resetPasswordNote: "重置后该用户的登录会话全部失效，需用新密码重新登录",
    deleteUserTitle: (u: string): string => `删除用户 ${u}`,
    deleteUserConfirm: (u: string): string =>
      `将删除用户 ${u} 及其名下全部 Project（含数据目录），不可恢复。`,
  },

  project: {
    switcher: "Project",
    create: "新建 Project",
    createTitle: "新建 Project",
    id: "Project id",
    idHint: "2~64 位：小写字母开头，仅小写字母、数字与下划线；创建后不可修改",
    idPrefixHint: "id 固定以「用户名-」为前缀，后接小写字母、数字或下划线；创建后不可修改",
    displayName: "显示名",
    /** Create dialog only: leaving the name empty falls back to the id. In Project settings the saved name cannot be blanked. */
    displayNameHint: "留空则使用 Project id 作为名称",
    settings: "Project 设置",
    settingsTitle: "Project 设置",
    members: "成员",
    addMember: "添加成员",
    removeMember: "移除",
    removeMemberTitle: "移除成员",
    removeMemberConfirm: (user: string): string =>
      `将 ${user} 移出该 Project？对方会立即失去访问权限，之后可以重新添加。`,
    /** New-conversation defaults section (Project settings): prefills each new conversation's agent / working directory / approval mode / thinking level / default model. */
    chatDefaultsTitle: "新对话默认值",
    chatDefaultsHint: "新建对话时预填的默认值：Agent、工作目录、审批模式、思考等级与默认模型。",
    chatDefaultsAgent: "Agent",
    chatDefaultsNotSet: "未设置",
    chatDefaultsApprovalNotSet: "未设置（默认全部放行）",
    chatDefaultsThinkingNotSet: "未设置（跟随智能体配置）",
    /** The model default shares its source with the Models page (the same default_model); this is just another entry point. */
    chatDefaultsModelHint: "与模型页的默认模型同步",
    /** Settings dialog tab rail. */
    settingsTabGeneral: "通用",
    settingsTabMembers: "成员",
    settingsTabDefaults: "默认值",
    settingsTabSecurity: "安全策略",
    projectIdLabel: "Project ID",
    deleteProjectDesc: "项目目录将被递归删除，不可恢复。",
    /** Security-policy page (Project settings): disclosed by the "?" beside the tab heading. */
    commandPolicyInfo:
      "命令文本经空白与引号归一化后逐条匹配已启用规则的正则表达式。命中「拒绝」规则即拒绝执行，命中「需确认」规则则等人同意后才执行，都不受审批模式影响；两种规则同时命中时以拒绝为准。这是防事故的护栏：运行期才拼出的命令不在覆盖范围内。",
    commandPolicyEnable: "启用策略",
    commandPolicyEnableDesc: "关闭后所有规则都不再拦截。",
    commandPolicyRules: "规则",
    commandPolicyRestore: "恢复默认",
    /** Buffered like every edit (Save writes it), but it replaces the whole list in one click. */
    commandPolicyRestoreConfirm:
      "恢复为默认规则？列表中的所有规则（包括自定义规则）都会被替换，保存后生效。",
    commandPolicyAddRule: "添加规则",
    commandPolicyEditRule: "编辑",
    commandPolicyApplyRule: "确定",
    commandPolicyEmpty: "没有规则。",
    commandPolicyOn: "已启用",
    commandPolicyOff: "已停用",
    commandPolicyRuleName: "名称",
    commandPolicyRulePattern: "正则表达式",
    commandPolicyRuleDesc: "描述",
    commandPolicyRuleAction: "命中时",
    commandPolicyActionDeny: "拒绝",
    commandPolicyActionAsk: "需确认",
    commandPolicyAskPill: "需确认",
    commandPolicyAskPillHint: "命中的命令要等人允许后才运行，不受审批模式影响。",
    commandPolicyInvalidPattern: "正则表达式无效",
    /** The rule table's column titles where the editor's field labels would not fit. */
    commandPolicyColPattern: "正则表达式",
    commandPolicyColEnabled: "启用",
    commandPolicyRuleSwitch: (name: string) => `启用规则 ${name}`,
    commandPolicyEditRuleNamed: (name: string) => `编辑规则 ${name}`,
    commandPolicyDeleteRuleNamed: (name: string) => `删除规则 ${name}`,
    /** Save refused because the server cannot compile one rule's pattern; `reason` is the engine's own words. */
    commandPolicyPatternRejected: (name: string, reason: string) =>
      `规则「${name}」的正则表达式在服务器上无法编译（${reason}），已转到它所在的页。`,
    commandPolicyPatternRejectedHint: (reason: string) =>
      `服务器无法编译这条规则的正则表达式：${reason}。编辑或删除它后再保存。`,
    /** A stored rule the server cannot compile: matching skips it. `reason` is the engine's own words. */
    commandPolicyRuleSkipped: (reason: string) =>
      `这台服务器编译不了这条规则的正则表达式（${reason}），匹配命令时会跳过它，它不拦截任何命令。请编辑或删除它。`,
    /** The row mark beside such a rule's name, as read aloud. */
    commandPolicyPatternMark: "正则表达式无法编译",
    deleteProject: "删除 Project",
    deleteConfirm: "确认删除该 Project？项目目录将被递归删除，不可恢复。",
    deleteDefaultForbidden: "default_project 与 CLI 共用，不允许在 Web 端删除",
    deleteLastForbidden:
      "这是当前账号最后一个 Project，删除后将无 Project 可用；请先创建新的 Project",
    noCredentialTitle: "尚未配置模型 credential",
    noCredentialBody: "当前 Project 的默认模型尚未配置 API key，发起对话前请先前往模型页配置。",
    goToModels: "前往模型页",
    later: "稍后再说",
  },

  /** The "Create with AI" kit (features/ai-create): the pair of create buttons, the prompt panel and the bridge into a new conversation with the Project's default agent. */
  aiCreate: {
    withAi: "用 AI 创建",
    manual: "手动创建",
    editInChat: "在新对话中编辑",
    copyPrompt: "复制提示词",
    examplesTitle: "试试这些示例",
    fullPrompt: "完整提示词",
    /** Who does the work, and where: the panel's lead line. */
    byAgent: (name: string): string => `将由「${name}」在新对话中完成`,
    chooseAgent: "执行的智能体",
    placeholder: "描述你想要什么，越具体越好",
    /** Accessible name of the prompt box (it has no visible label). */
    promptLabel: "提示词",
    noAgent: "当前 Project 还没有智能体",
  },

  agent: {
    /**
     * Toast after a save on this page: when the change reaches a Session. Core assembles the
     * Agent State into each model context, so a running conversation sees it only after its
     * next compaction; a new conversation starts with it.
     */
    savedTakesEffect: "已保存。新对话立即生效；进行中的对话在下一次压缩后生效。",
    /** Save feedback when the change touched compaction settings only: the engine re-reads them at every compaction checkpoint, so a running conversation does not have to reach one first. */
    savedTakesEffectNow: "已保存，立即生效（包括进行中的对话）。",
    /** Appended to an action's own toast (skill install / uninstall) — same timing statement. */
    takesEffectSuffix: "；新对话立即生效，进行中的对话在下一次压缩后生效",
    listTitle: "Agents",
    searchPlaceholder: "搜索 Agent：id / 名称 / 描述",
    searchEmpty: "没有匹配的 Agent",
    /** The list's grouping select: its accessible name, and its options, each a phrase that says what it does. */
    groupByLabel: "Agent 分组方式",
    groupBy: { author: "按作者分组", none: "不分组" },
    /** The section titles of the grouping by author, in the order the list shows them. */
    authorGroups: {
      user: "用户创建",
      agent: "智能体创建",
      company: "公司模式创建",
    } satisfies Record<AgentAuthor, string>,
    /** A group header's count. */
    agentCount: (n: number): string => `${n} 个 Agent`,
    /** The Overview tab's author select: its label, its options and what the "?" beside it says. */
    authorLabel: "作者",
    authors: { user: "用户", agent: "智能体", company: "公司模式" } satisfies Record<
      AgentAuthor,
      string
    >,
    authorInfo:
      "这个 Agent 是怎么来的：用户手动创建、智能体在对话中创建，或在公司模式中创建。智能体列表可以按它分组。",
    create: "创建 Agent",
    createTitle: "创建 Agent",
    id: "Agent id",
    idHint: "2~64 位：小写字母开头，仅小写字母、数字与下划线；创建后不可修改",
    /** The id field's generation clause: the create dialog's name field is labelled Name, not display name. */
    idGenerateHint: "；也可以从名称生成",
    nameHint: "留空则使用 Agent id 作为名称",
    description: "描述",
    /** Create dialog's skill picker: the library skills installed into the new Agent. */
    createPlugins: "插件",
    createPluginsPlaceholder: "未选择插件",
    createPluginsPicked: (n: number): string => `已选 ${n} 个插件`,
    createPluginsHint:
      "创建时安装到该 Agent（技能、钩子包、MCP 服务器与工作台），之后可在其设置的「插件」里增删",
    createPluginsEmpty: "插件库暂无可安装的插件",
    /** Where the new Agent is created (shown once a machine is connected), and its "?". */
    createLocation: "位置",
    createLocationHere: "本机",
    createLocationInfo:
      "新 Agent 建在哪台服务端上。建在机器上的 Agent 归那台机器所有：插件取那台机器的插件库，之后的设置、对话与删除也都在那台机器上进行。",
    /** The confirmation a picked plugin's stdio MCP server asks for before the Agent is created: the question; the commands follow it. */
    createStdioQuestion: (agent: string): string => `创建 ${agent}？`,
    /** The directory-skills picker's trigger (the field's own label is createDirSkills). */
    createSkillsPlaceholder: "未选择技能",
    createSkillsPicked: (n: number): string => `已选 ${n} 个技能`,
    createDirSkills: "从项目目录导入技能",
    createDirSkillsPick: "未选择目录",
    createDirSkillsHint: "选择一个项目目录，读取其 .agents/skills 与 .claude/skills 下的技能",
    createDirSkillsEmpty: "该目录下没有可安装的技能",
    createDirSkillsFound: (n: number): string => `该目录下找到 ${n} 个技能`,
    createDirSkillsClear: "不从目录导入",
    /** The create dialog's footer line: an Agent from an exported file is the page's 「导入 Agent」. */
    createFromFileHint: "要从导出的文件新建 Agent？",
    /**
     * The "Create with AI" dialog, a separate surface from the create form above: its title, the
     * lead line, the prompt box's placeholder, the clickable examples and the fixed instruction
     * tail joined after the draft (composeAiPrompt). The tail follows the agent-initialization
     * skill's contract — a new agent under the current Project, only the skills it needs, no
     * other agent touched, the id reported at the end.
     */
    aiCreateTitle: "用 AI 创建 Agent",
    aiCreateIntro:
      "描述这个智能体要做什么、面向谁、产出什么；执行的智能体会用 agent-initialization 技能在当前 Project 里创建它。",
    aiCreatePlaceholder: "例如：创建一个帮我把会议录音整理成待办清单的智能体…",
    aiExamples: [
      {
        key: "jotting",
        label: "随记智能体",
        description: "零碎想法整理成一套 Markdown 文件体系",
        prompt:
          "创建一个随记智能体：我会不断向它发送零碎的想法和只言片语，它要在工作区里把这些内容整理成一套 Markdown 文件体系（按主题建文件、维护一个索引文件、合并重复内容、保留时间线），每次收到内容后回复归档到了哪个文件。",
      },
      {
        key: "finance",
        label: "金融 Copilot",
        description: "财报、行情与新闻的基本面与估值分析",
        prompt:
          "创建一个金融 Copilot 智能体：能读取我提供的财报、行情数据与新闻链接，做基本面与估值分析，用表格与要点输出结论，标注不确定性与数据来源，不给出直接的买卖建议。",
      },
      {
        key: "rag",
        label: "文档 RAG 智能体",
        description: "先给 docs/ 建索引，回答时引用出处",
        prompt:
          "创建一个文档问答智能体：我会把资料放进工作区的 docs/ 目录，它要先建立索引（按文件与章节写摘要），回答问题时引用具体文件与段落，没有依据时明确说不知道。",
      },
      {
        key: "research",
        label: "深度研究报告智能体",
        description: "提纲、多轮检索与交叉验证，产出带引用的报告",
        prompt:
          "创建一个深度研究报告智能体：给定一个课题，它要先制定研究提纲，多轮检索与阅读资料并交叉验证事实，最后在工作区生成一份带目录、引用与附录的 Markdown 报告。",
      },
      {
        key: "report-writer",
        label: "报告写作智能体",
        description: "零散材料整理成结构化报告；id 为 report-writer",
        prompt:
          "创建一个报告写作智能体，agent id 用 report-writer：擅长把零散材料整理成结构化的商业或技术报告（摘要、背景、分析、结论与建议），产出 Markdown 文件，并附一份写作检查清单。",
      },
    ],
    aiCreateTail: [
      "请使用 agent-initialization 技能，在当前 Project 中按上面的描述新建一个智能体：",
      "- 上面给了 agent id 就用它，否则取一个简短的语义 id（小写字母开头，可含数字、下划线或连字符）；目标目录已存在时停下来告诉我，不要覆盖。",
      "- 以 default_agent 的 system_config.yaml 为底，设置它的 name、description 与 version，并把 author 设为 agent（由智能体创建），把角色与行为规则写进它的 agent_state/AGENTS.md。",
      "- 只从插件库（default_agent 已安装的技能目录）复制它真正需要的技能，不要多装。",
      "- 不要改动其他智能体；完成后按技能要求做校验。",
      "最后告诉我：新智能体的 id、安装了哪些技能，以及怎样开始和它对话（Agents 页该智能体卡片上的「新建对话」）。",
    ].join("\n"),
    /** The list's call to action while the Project has no agent beyond the built-in default. */
    firstAgentTitle: "还没有自己的智能体",
    firstAgentDesc: "描述你想要的智能体，让 AI 帮你创建；也可以手动配置。",
    installFromGist: "安装 Agent",
    installTitle: "安装 Agent",
    installDesc: "粘贴来源，先读取并检查，再选择新 Agent 的 id 安装。安装的是定义，不带任何状态。",
    installGist: "来源",
    installSourceHint:
      "支持：gist 链接或 id；npm:<包名>[@版本]；GitHub 仓库链接（默认分支，或 /tree/<分支>）；GitHub release 链接；git 地址（git+…、git@…、以 .git 结尾）；指向 tar.gz 的 http(s) 链接。仓库本身是一个 Agent 目录（有 agent_state/、workflows/）即可，不必带清单。",
    installKind: "来源类型",
    installKindAuto: "自动识别",
    installKindGithub: "GitHub 仓库",
    installKindRelease: "GitHub release",
    installKindUrl: "tar.gz 链接",
    installRead: "读取",
    installReading: "读取中…",
    installChangeGist: "换一个来源",
    install: "安装",
    installing: "安装中…",
    installed: (agentId: string) => `已安装 Agent ${agentId}`,
    packageSummary: (files: number, size: string) => `${files} 个文件 · ${size}`,
    packagedBy: (version: string) => `由 PenguinHarness ${version} 打包`,
    packageExcludes: "不包含：记忆、工作区、工作流的 state.json、版本历史、密钥库。",
    publishToGist: "发布到 gist",
    publishTitle: "发布到 GitHub gist",
    publishDesc:
      "把这个 Agent 的定义作为一组可读的文本文件发布到 gist；别人（或另一台机器）可以从它安装出一个干净的同款 Agent。",
    publishNoToken:
      "服务器还没有 GitHub 身份，无法发布：在服务器上用 `gh auth login`（需要 gist 权限）登录，或由管理员在 设置 → 分享 里存一个 token。",
    publishGistId: "改发布到另一个 gist",
    publishGistIdPlaceholder: "留空即可",
    publishGistIdHint:
      "留空时：内容有变化才更新这个 Agent 自己的 gist，没变化则不发请求；从未发布过则新建。填入链接或 id 会改用那个 gist，并强制发布一次（gist 被删或被手改时用它）。",
    publishPublic: "公开 gist",
    publishViaGh: "将以服务器上 gh CLI 已登录的身份发布。",
    publishViaToken: "将以服务器保存的 GitHub token 发布。",
    publishUpdates: "将更新：",
    publishUnchanged: "gist 已经是这个内容，未做改动（也没有调用 API）。",
    publish: "发布",
    publishUpdate: "更新 gist",
    publishing: "发布中…",
    published: (files: number, size: string) => `已发布 ${files} 个文件（${size}）。`,
    sessionCount: (n: number): string => `${n} 个 Session`,
    toolCount: (n: number): string => `${n} 个工具`,
    vaultKeyCount: (n: number): string => `${n} 个密钥`,
    scheduleCount: (n: number): string => `${n} 个定时任务`,
    memoryCount: (n: number): string => `${n} 条记忆`,
    updatedAt: "最后修改",
    activity: (days: number): string => `近 ${days} 天 Session 活跃度`,
    settings: "Agent 设置",
    backToList: "返回 Agents",
    tabOverview: "概览",
    tabPrompt: "系统提示词",
    tabMemory: "记忆",
    tabRuntime: "运行参数",
    tabTools: "工具",
    tabPlugins: "插件",
    tabVault: "密钥保险柜",
    tabSchedules: "定时任务",
    tabApi: "API",
    stateDir: "State 路径",
    copyStateDir: "复制 State 路径",
    agentsMd: "AGENTS.md",
    systemPrompt: "系统提示词",
    placeholdersTitle: "可用占位符（点击插入）",
    insertPlaceholder: "插入到系统提示词光标处",
    /** Order must match the default system prompt (core default-config.ts DEFAULT_SYSTEM_PROMPT). Inner tokens ({{VAULT_KEYS}} 等) live in each feature tab's promptPlaceholders instead. */
    placeholders: [
      ["{{AGENTS_MD}}", "注入 AGENTS.md 内容"],
      ["{{VAULT}}", "注入保险柜区块（vault.prompt，含键名清单）；开关关闭时为空"],
      ["{{SKILLS}}", "注入技能区块（skills.prompt，含已安装技能元数据）；开关关闭时为空"],
      [
        "{{MEMORY}}",
        "注入记忆区块：memory.prompt 加 memory.workspace_prompt（仅持久工作区）；关闭记忆时为空",
      ],
      ["{{SCHEDULES}}", "注入定时任务区块（schedules.prompt，含任务名清单）；开关关闭时为空"],
      ["{{PLATFORM}}", "运行平台"],
      ["{{OS_VERSION}}", "操作系统版本"],
      ["{{SHELL}}", "命令执行使用的 Shell"],
      ["{{DATE}}", "当前日期"],
      [
        "{{PROJECT_DIR}}",
        "PenguinHarness 应用数据根目录（存放全部 Agent 数据与 Project 级数据；不是本次任务的工作目录）",
      ],
      ["{{AGENT_ID}}", "当前 Agent id"],
      ["{{CWD}}", "Workspace 绝对路径"],
      ["{{PROVIDER}}", "模型 provider 分组"],
      ["{{MODEL_ID}}", "上游模型 id"],
      ["{{SESSION_ID}}", "当前 Session id"],
    ] as ReadonlyArray<readonly [string, string]>,
    maxTurns: "单次任务最大轮数",
    maxTurnsHint: "-1 表示不限制",
    maxTokens: "最大输出 Token 数",
    timeoutMs: "模型响应超时（毫秒）",
    timeoutMsHint: "等待上游下一个事件的空闲上限，毫秒；不是整次请求的总时长上限",
    compaction: "上下文压缩",
    maxContextLength: "上下文 Token 阈值",
    maxContextLengthHint: "触发压缩的上下文阈值",
    maxSessionTurns: "会话轮数阈值",
    maxSessionTurnsHint: "触发压缩的轮数阈值",
    compactionMode: "压缩方式",
    compactionModeNames: { summarize: "生成摘要", discard: "丢弃上下文" } as Readonly<
      Record<string, string>
    >,
    compactionModeOptions: [
      ["summarize", "先让模型为旧上下文生成摘要，再从摘要续接新的上下文窗口（缺省）。"],
      ["discard", "不生成摘要，直接丢弃旧上下文，下一轮从新窗口重新开始。"],
    ] as ReadonlyArray<readonly [string, string]>,
    compactionPrompt: "摘要提示词",
    maxRounds: "最多工具轮数",
    maxRoundsInfo:
      "生成摘要时，模型在给出摘要之前最多可用几轮工具调用（例如写交接文件）；用尽仍没有摘要，下一个上下文以交接说明开头。",
    maxRoundsHint: "0 表示不留工具轮",
    maxRoundsInvalid: "必须是 ≥ 0 的整数",
    compactionReminder: "每轮提醒",
    compactionReminderInfo: "生成摘要期间，每个工具轮之后附在工具输出后面发给模型的一行。",
    compactionReminderHint:
      "可用占位符 {{ROUNDS_USED}}、{{ROUNDS_LEFT}}、{{SCRATCHPAD_DIR}}；留空则不发提醒",
    compactionHandoffNote: "交接说明",
    compactionHandoffNoteInfo:
      "取不到摘要时，下一个上下文以这段说明开头：harness 从 Trace 文件填入占位符，不再请求模型。",
    compactionHandoffNoteHint:
      "可用占位符 {{ERROR}}、{{USER_MESSAGES}}、{{LAST_TURN}}、{{TRACE_PATH}}、{{SCRATCHPAD_DIR}}；留空则只留引述的内容",
    numberInvalid: "必须是 > 0 的整数或 -1",
    numberCannotClear: "已保存的值不能清空：请填写数值，或点「重置」还原",
    toolFieldInvalid: (name: string, field: string) => `${name}: ${field} 必须是 > 0 的整数或 -1`,
    deleteTool: "删除工具",
    deleteToolNamed: (name: string): string => `删除工具 ${name}`,
    deleteToolBody: (name: string): string =>
      `删除「${name}」后，此 Agent 将无法使用该工具。新会话立即采用，已有会话在下一次重建上下文后采用。其他未保存的设置不会一并提交。`,
    toolPermission: "访问权限",
    permissionReadLabel: "只读",
    permissionReadDescription: "仅读取。审批模式为「只读」时自动放行，无需确认。",
    permissionReadWriteLabel: "可读写",
    permissionReadWriteDescription: "可修改。审批模式为「只读」时需人工确认。",
    toolTimeout: "执行超时（毫秒）",
    toolMaxOutput: "最大输出字符数",
    toolCallDescription: "调用说明",
    callDescriptionHint:
      "开启后，模型会为每次工具调用写一句说明，并在运行时显示。关闭后不再请求这段说明。仅支持带说明参数的工具。",
    mcpServers: "MCP Server",
    mcpDesc:
      "连接外部 MCP Server：其工具以 mcp__<name>__<tool> 并入本 Agent 的工具列表。此区块的改动即时保存。",
    mcpEmpty: "尚未配置 MCP Server",
    mcpAdd: "添加 MCP Server",
    mcpEditTitle: "编辑 MCP Server",
    mcpRemove: "删除",
    mcpName: "名称",
    mcpNameHint: "工具名前缀：mcp__<name>__<tool>；限字母、数字、_ 和 -",
    mcpTransport: "连接方式",
    mcpTransportStdio: "本地进程：启动 command 后经 stdin/stdout 通信",
    mcpTransportHttp: "Streamable HTTP：当前规范的远程 transport",
    mcpTransportSse: "旧版 HTTP+SSE：仅为未迁移的服务保留",
    mcpTarget: "启动命令 / 地址",
    mcpCommand: "启动命令",
    mcpArgs: "命令参数",
    mcpArgsHint: "每行一个参数",
    mcpEnv: "环境变量",
    mcpEnvHint:
      "每行一条 KEY=value；值中的 ${KEY} 在连接时取自该 Agent 的密钥保险柜，保险柜的其余内容不注入 MCP Server 进程",
    mcpCwd: "工作目录",
    mcpCwdHint: "留空则使用本次 Session 的 Workspace",
    mcpUrl: "服务地址",
    mcpHeaders: "请求头",
    mcpHeadersHint:
      "每行一条 Header-Name: value（如 Authorization 等认证头）；值中的 ${KEY} 在连接时取自该 Agent 的密钥保险柜",
    mcpPermission: "访问权限",
    mcpPermissionAuto: "自动识别",
    mcpPermissionAutoLabel: "自动识别",
    mcpPermissionAutoDescription:
      "每个工具按自己的 readOnlyHint 注解取值：声明了就是只读，否则为读写。",
    mcpPermissionReadDescription:
      "该 Server 的全部工具一律视为只读，无论其自身声明。审批模式为「只读」时自动放行。",
    mcpPermissionReadWriteDescription:
      "该 Server 的全部工具一律视为读写，无论其自身声明。审批模式为「只读」时需人工确认。",
    mcpPermissionHint:
      "只有 read-only 审批模式会读这个等级，allow-all / deny-all / always-ask 一律不看。它不限制 Server 本身能做什么——把并非只读的 Server 标为只读，只是撤掉了 read-only 模式本会索要的那次确认。",
    mcpConnectTimeout: "连接超时（毫秒）",
    mcpBudgetsHint:
      "留空使用默认值：connectTimeoutMs 是连接与工具发现预算（默认 10000）；timeoutMs / maxOutputLength 作用于该 Server 的全部工具。",
    mcpNameInvalid: "限字母、数字、_ 和 -，且以字母或数字开头",
    mcpUrlInvalid: "必须是合法的 http(s) URL",
    mcpLineInvalid: (line: number): string => `第 ${line} 行格式无效`,
    mcpNumberInvalid: "必须是 > 0 的整数",
    mcpDuplicateName: "同名 Server 已存在",
    mcpTest: "测试连接",
    /** The MCP table header's button: tests every server in turn (a single one is tested from its edit dialog). */
    mcpTestAll: "全部测试",
    /** A test of an entry that reads the vault and is not saved as it is: the server fills nothing in (the edit dialog's note, the badge's hover). */
    mcpTestSaveFirst: "先保存，再测试：用到密钥保险柜中的值的条目，只按保存后的内容测试。",
    mcpTestSaveFirstBadge: "先保存",
    mcpTesting: "测试中…",
    mcpTestOk: (toolCount: number, latencyMs?: number): string => {
      const timing = latencyMs !== undefined ? `（${(latencyMs / 1000).toFixed(1)}s）` : "";
      return toolCount === 0
        ? `连接成功，但该 Server 未暴露任何工具${timing}`
        : `连接成功，发现 ${toolCount} 个工具${timing}`;
    },
    mcpTestFail: (detail: string): string => `连接失败：${detail}`,
    mcpTestAllConfirm: (n: number): string =>
      `将逐一连接已配置的 ${n} 个 MCP Server 并做工具发现（真实连接，不保存任何改动），结果显示在各行上。`,
    mcpTestAllStart: "开始测试",
    mcpTestPending: "测试中…",
    mcpTestBadge: (toolCount: number, latencyMs?: number): string =>
      `${toolCount} 个工具${latencyMs !== undefined ? ` · ${(latencyMs / 1000).toFixed(1)}s` : ""}`,
    mcpTestBadgeFail: "连接失败",
    mcpDeleteTitle: "删除 MCP Server",
    mcpDeleteConfirm: (name: string): string =>
      `确认删除 MCP Server「${name}」？其工具自下次 Session 起不再可用。`,
    /** A server a plugin installed: its row's mark, the edit dialog's line, and its removal's reminder. */
    mcpInstalledBy: (plugin: string): string => `由插件 ${plugin} 安装`,
    mcpFromPlugin: (plugin: string): string => `来自插件 ${plugin}：重新安装该插件会覆盖此条目。`,
    mcpRemoveFromPlugin: (plugin: string): string =>
      `它由插件 ${plugin} 安装，可在这个 Agent 的「插件」里重新装回。`,
    defaultValue: "（缺省）",
    /** Reset link next to the runtime dropdowns: rewinds the local pick back to "not overridden" (the menus offer no inherit row). */
    /** The hint on a machine Agent's `[SSH: …]` tag: whose Agent this is, and where its actions go. */
    onMachineHint: (machine: string) =>
      `这个 Agent 在 ${machine} 上：设置、对话与删除都在那台机器上进行，和本服务端同 id 的 Agent 互不相干。`,
    /** The disabled Usage button on a machine's Agent: what the usage center counts. */
    usageThisServerOnly: "成本中心只统计本服务端的 Agent",
    /** Why a connected machine's Agent cards wait: its list has not answered in this page load yet. */
    readingMachineAgents: (machine: string): string => `正在读取 ${machine} 的 Agent…`,
    /** Delete's confirmation for a machine's Agent: the machine it is deleted on. */
    deleteConfirmOnMachine: (name: string, machine: string): string =>
      `确认删除 ${machine} 上的 Agent「${name}」？它在那台机器上的目录（含全部 Trace）将被递归删除，不可恢复。`,
    deleteAgent: "删除 Agent",
    builtinUndeletable: "内置 Agent 不可被删除",
    /** The Agents page's section of organization employees, and its "?" (what an employee is here). */
    employeesSection: "公司模式员工",
    employeesSectionInfo:
      "这些 Agent 是组织的员工，在公司模式里工作。这里照样可以和它们对话、修改设置；员工在公司模式离任后才能删除。",
    /** One organization an employee works in, on its card: `<organization> · <title>`. */
    employmentLine: (orgName: string, title: string): string => `${orgName} · ${title}`,
    /** The disabled delete button's tooltip on an employee: every organization it works in. */
    employedUndeletable: (employments: ReadonlyArray<{ orgName: string; title: string }>): string =>
      `该 Agent 是${employments.map((e) => `组织「${e.orgName}」的员工（${e.title}）`).join("、")}，请先在公司模式让其离任`,
    /** The sidebar's Agent group header tooltip, when the Agent is an employee. */
    employeeMark: (employments: ReadonlyArray<{ orgName: string; title: string }>): string =>
      `公司模式员工：${employments.map((e) => `${e.orgName} · ${e.title}`).join("、")}`,
    deleteConfirm: (name: string): string =>
      `确认删除 Agent「${name}」？其目录（含全部 Trace）将被递归删除，不可恢复。`,
    /**
     * The delete's progress card: its title while the Agent's files are removed in the
     * background, once they are all gone, and when some could not be removed.
     */
    deletingAgent: (name: string): string => `正在删除 Agent「${name}」`,
    deletedAgent: (name: string): string => `已删除 Agent「${name}」`,
    deleteIncomplete: (name: string): string => `Agent「${name}」有文件未能删除`,
    /** The card's line: while the folder is walked, while it is removed, and at the end (files and folders alike). */
    deleteCounting: (found: number): string =>
      `正在统计，已找到 ${found.toLocaleString("zh-CN")} 项`,
    deleteRemoving: (removed: number, total: number): string =>
      `已删除 ${removed.toLocaleString("zh-CN")} / ${total.toLocaleString("zh-CN")} 项`,
    deleteRemoved: (total: number): string => `共删除 ${total.toLocaleString("zh-CN")} 项`,
    /** A removal that stopped short: the operating system's reason, and when the rest goes. */
    deleteRetryOnRestart: (error: string): string =>
      `${error}。其余文件会在服务端下次启动时再删除。`,
    /** Agent State section: the State version with the export / replace actions, plus the copyable State path. */
    stateTitle: "Agent State",
    stateVersion: "Agent State 版本",
    transferDesc:
      "「导出…」把该 Agent 打成一个 zip；「从文件替换…」用导出的文件替换它的 Agent State，对话、保险柜与 API 密钥保留，替换前先写一份备份快照。",
    exportOpen: "导出…",
    replaceOpen: "从文件替换…",
    exportAgent: "导出 Agent",
    importAgent: "导入 Agent",
    exportTitle: (name: string): string => `导出 Agent：${name}`,
    exportInclude: "包含",
    /** The parts an export can include that have no tab of their own (they share the Plugins tab). */
    exportSkills: "技能",
    exportHooks: "钩子",
    exportWorkbenches: "工作台",
    exportWorkbenchData: "含其数据",
    exportSchedulesHint: "导入后会按计划运行",
    exportTraces: "对话",
    exportTracesNone: "不含",
    exportTracesLast: "最近 N 条",
    exportTracesRange: "日期范围",
    exportTracesCount: "对话条数",
    exportVaultNote: "保险柜从不进包；配置里直接写的字面值会原样带出。",
    exportAction: "导出",
    exporting: "导出中…",
    replaceTitle: (name: string): string => `从文件替换：${name}`,
    migrateTitle: "从其他框架迁移",
    migrateInfo:
      "Project 的默认 Agent 会在新对话里用 agent-porting 技能读取来源、建好新的 Agent，并说明哪些内容没能迁移。Prompt 只填进输入框，发送由你决定。",
    migrateFramework: "来源框架",
    /** The framework list's last choice; the products keep their own names (agent-migration.ts). */
    migrateOther: "其他",
    migratePath: "路径",
    /** The label for 「其他」, where the field is required: there is no default directory to read. */
    migratePathOther: "路径或说明",
    /** The migration chat's prompt; `framework` is null for 「其他」. */
    migratePrompt: (framework: string | null, source: string, projectId: string): string =>
      [
        framework === null
          ? `把这个来源迁移成 PenguinHarness 的一个新 Agent：${source}`
          : `把 ${framework} 的配置迁移成 PenguinHarness 的一个新 Agent，来源：${source}`,
        "用 agent-porting 技能完成迁移：",
        "- 完整读取来源：指令文件、技能、命令、MCP 服务器、钩子、子 Agent 与记忆；只读，不改动来源里的任何文件。",
        "- 绝不复制密钥、令牌或密码的值，只记下需要填写的键名。",
        "- 在临时目录里按技能说明的 Agent zip 布局写出新 Agent。",
        `- 运行 \`penguin agent import <该目录> --project-id ${projectId}\` 导入；id 已被占用时用 --agent-id 换一个。`,
        "- 最后告诉我：新 Agent 的 id，映射了哪些内容，哪些没能映射及原因，以及需要在保险柜里填写的键。",
      ].join("\n"),
    importFileTitle: "导入文件",
    importFileHint: ".zip；1.0 之前也接受旧的 .tar.gz 快照包",
    importPick: "选择文件",
    importAction: "导入",
    importing: "导入中…",
    importExists: (id: string): string => `id ${id} 已存在`,
    importRename: "改用其他 id",
    importOverwrite: "覆盖现有 Agent",
    replaceAction: "替换",
    overwriteTitle: "替换 Agent State",
    overwriteBody: (agentId: string, file: string): string =>
      `用「${file}」替换「${agentId}」的 Agent State？文件里没有的部件、它的对话、保险柜与 API 密钥保留；替换前会先写一份备份快照。`,
    importDone: (name: string, overwritten: boolean, imported: number, skipped: number): string =>
      `${overwritten ? "已覆盖" : "已导入"} Agent「${name}」；对话：导入 ${imported} 个，略过已有的 ${skipped} 个`,
    resetConfigTitle: "还原为默认配置",
    resetConfigAction: "还原为默认配置",
    resetConfigConfirmBody:
      "此操作会用当前默认值覆盖该 Agent 的现有配置：自定义系统提示词、工具列表、模型/压缩参数与 MCP Server 全部被替换，仅保留名称、描述与作者。与 Skill 更新一样不可撤销，确认继续？",
    resetConfigDone: "配置已还原为当前默认值",
    /** Kernel section: which defaults generation the config is based on (dates; unrelated to the optimization counter shown as stateVersion), with the update / restore actions. */
    kernelTitle: "内核",
    kernelLegacy: "早于内核版本机制",
    kernelOutdatedHint: "内核有更新",
    /** The Agents-list card's dark-red capsule on an outdated Agent — a control, not a label: it opens the settings overview where the update runs. */
    kernelUpdateNeeded: "内核需要更新",
    kernelUpToDate: "已是最新",
    kernelUpdateTitle: "更新内核",
    /** Inline labels around the outdated line's two generation values (the values themselves render dark and semibold). */
    kernelCurrent: "当前",
    kernelLatest: "最新",
    kernelUpdateAction: "更新内核",
    kernelUpdateConfirmBody:
      "将把未自定义的设置页更新为当前内置默认值；改动过的设置页整页保持不变，并在结果中列出。名称、描述、作者、版本号与 MCP Server 不受影响。确认继续？",
    kernelUpdateDone: (version: string, advanced: number): string =>
      advanced > 0
        ? `内核已更新至 ${version}，${advanced} 个设置页跟进新默认`
        : `内核已更新至 ${version}，设置页均已是当前默认或保持自定义`,
    kernelUpdateKeptIntro: "以下设置页因自定义被整体保留：",
    kernelListSeparator: "、",
    /** The API tab: this server's switch for the Agent's public API, its approval mode, keys and examples. */
    apiEnable: "开启 API 访问",
    apiEnableHint:
      "外部程序可通过 URL、密钥与 Agent ID 与此 Agent 对话；对话默认归档，列在设置的「已归档对话」中。",
    apiOwnerOnly: "只有 Project 所有者可以更改这些设置。",
    apiAdminOff:
      "管理员已在服务器设置中关闭 Agent API：所有 API 请求都会被拒绝，这里的设置与密钥保留。",
    apiRunLimits: "运行设置",
    apiConcurrency: "最大并发数",
    apiConcurrencyHint:
      "本 Agent 同时运行的会话上限。达到上限后，新的 API 运行请求返回 HTTP 429。保存后立即生效，不中断正在运行的会话。",
    apiConcurrencyInvalid: "请输入大于 0 的整数。",
    apiReadDocs: "查看使用文档",
    apiCopyAgentPrompt: "复制给 Agent 的提示词",
    apiAgentPrompt: (docsUrl: string, baseUrl: string, agentRef: string) =>
      `请先阅读 PenguinHarness Agent API 使用文档：${docsUrl}，然后帮我编写调用此 Agent 的代码。\n\nBase URL: ${baseUrl}\nAgent ID: ${agentRef}\n\n使用 @prismshadow/amsp SDK：stream() 逐条读取记录，await run() 获取完整结果。需要密钥时，从 PENGUIN_AGENT_KEY 环境变量读取，不要硬编码。用 sessionId 继续已有会话。按文档处理审批请求和 HTTP 429；收到 429 时遵循 Retry-After。`,
    apiSessionSettings: "新会话设置",
    apiSessionSettingsHint:
      "应用于之后新建的 API 会话。模型留空使用 Project 默认模型，思考等级留空使用 Agent 配置，工作区留空则创建临时工作区。",
    apiApprovalMode: "审批模式",
    apiApprovalModeHint:
      "应用于之后新建的 API 会话；需要确认时，确认请求会发给调用方，也可在 Web App 中回答。",
    apiConnection: "连接",
    apiBaseUrl: "Base URL",
    /** A machine's Agent: its API is that machine's server, at this address over there. */
    apiBaseUrlOnMachine: (machine: string): string => `Base URL（在 ${machine} 上）`,
    apiAgentId: "Agent ID",
    /** A copy button beside a connection value, named for what it copies. */
    apiCopy: (what: string): string => `复制 ${what}`,
    apiKeys: "密钥",
    apiKeysEmpty: "还没有密钥。",
    apiNewKey: "新建密钥",
    apiKeyName: "密钥名称",
    apiKeyCreated: "创建",
    apiKeyLastUsed: "最近使用",
    apiKeyNever: "从未",
    apiKeyShownOnce: "此密钥只显示一次，请立即复制。",
    apiCopySecret: "复制密钥",
    apiKeyDone: "完成",
    apiDeleteKey: "删除密钥",
    apiDeleteKeyBody: (name: string): string =>
      `删除密钥「${name}」？使用它的程序会立即被拒绝，此操作不可撤销。`,
    apiOpen: "允许无密钥访问",
    apiOpenHint: "任何能访问此地址的程序都能与该 Agent 对话；仅建议本机使用。",
    apiExamples: "示例",
    /** Turning the Agent's API off asks first: every program using it is refused from then on. */
    apiOpenTitle: "允许无密钥访问？",
    apiOpenBody:
      "开启后，任何能访问此服务器地址的程序都无需密钥即可与该 Agent 对话，用的是本 Project 的模型与凭据，工具按 API 会话的审批模式执行。仅建议在只监听本机的服务器上开启。",
    apiOpenConfirm: "仍然开启",
    apiOffTitle: "关闭 API 访问？",
    apiOffBody: "外部程序会立即无法与此 Agent 对话。审批模式与密钥保留，重新开启后照常可用。",
    apiOff: "关闭",
    /** The Agents list's plug mark on an Agent whose API is on. */
    apiOn: "已开启 API 访问",
    /** The tab's Try it: one real API run on the owner's sign-in, shown as a program receives it. */
    apiTry: "试一试",
    apiTryHint:
      "以你的登录身份走程序用的同一条运行路由，收到的就是程序会收到的事件流；开出的会话默认归档，列在「已归档对话」中。",
    apiTryExample: "现在几点了？",
    apiTryRun: "运行",
    apiTryStop: "停止",
    /** The input's placeholder once a run has named its Session: the next run continues it. */
    apiTryFollowUp: "继续这个会话…",
    apiTryNewSession: "新会话",
    /** The output's two views: the stream with fragments merged, and its `data:` lines as received. */
    apiTryRendered: "渲染",
    apiTryRaw: "原始",
    apiTryCopyRaw: "复制原始行",
    /** The output before the first run. */
    apiTryEmpty: "运行后，事件流显示在这里。",
    apiTryStatus: "状态",
    apiTryRequests: "Request",
    apiTryTokens: "Token（输出 / 合计）",
    apiTryCacheRead: "缓存读",
    apiTryCacheWrite: "缓存写",
    apiTryElapsed: "用时",
    apiTryStreamBroken: "事件流在 data: [DONE] 之前结束。",
    apiTryUnfinished: "运行没有走到终点：最后一个 task_begin 没有闭合。",
  },

  models: {
    title: "模型配置",
    addCustom: "添加自定义模型",
    addToGroup: "添加模型",
    editTitle: "模型配置",
    addTitle: "新增模型",
    /** Add-dialog note for a group that pins one protocol on every entry (fed the client type): the protocol is not a choice here, and the endpoint is the user's own. */
    addProtocolHintPinned: (protocol: string): string =>
      `本分组的模型固定使用 ${protocol} 协议，base URL 填你自己的服务地址`,
    /** The same note where the group also supplies the endpoint (a gateway, or a group whose settings name one): blank fields follow the group. */
    addProtocolHintInherit: (protocol: string): string =>
      `本分组的模型使用 ${protocol} 协议；base URL、API key 与协议留空即继承分组`,
    autoRouteNone:
      "厂商分组按模型 ID 开头的厂商前缀（gpt-、claude-、gemini-、glm-、kimi-、deepseek-、minimax-）路由，该模型 ID 无法路由；若使用 OpenAI 兼容接口，可转为自定义模型。",
    useCustomGroup: "转为自定义模型",
    /** Warning on a hand-added vendor-group row whose model id MMSP cannot route — it begins with no known vendor prefix (such a row can no longer be created, only inherited). */
    vendorRowUnroutable:
      "该模型 ID 无法路由，运行时会失败：厂商分组只能路由以已知厂商前缀开头的模型 ID。",
    /** The way out offered beside that warning: opens the config dialog with the row already in the custom group. */
    moveToCustomGroup: "移到自定义分组",
    /** Connectivity test on a hand-added row: replaces MMSP's "No client for model" sentence, which names client types the user has no way to act on. */
    testNotRoutable:
      "连通失败：该模型 ID 无法路由。厂商分组只能路由以已知厂商前缀开头的模型 ID；把它移到自定义分组，并选择或检测其接口协议。",
    addGroup: "新增分组",
    addGroupTitle: "新增分组",
    addGroupDesc:
      "自建分组与 Custom 同语义。「导入模型」按端点检测或手选协议后获取其模型列表，只导入你勾选的模型，所填的 base URL、API key 与协议作为分组设置只写一次，导入的模型都跟随分组；「仅新增分组」建组后逐个添加。分组由模型条目承载，保存首个模型后即出现。",
    groupModeCreate: "仅新增分组",
    groupModeImport: "导入模型",
    /** The import's first action: list the endpoint's models into the pick list. */
    groupImportFetch: "获取模型列表",
    /** The import's second action, once the list is on screen: import the ticked models. */
    groupImportPicked: (n: number): string => `导入 ${n} 个模型`,
    /** The pick list's title, and the name of its rows. */
    groupImportPickTitle: "选择要导入的模型",
    /** Beside the title: ticked out of listed. */
    groupImportPickCount: (picked: number, total: number): string => `已选 ${picked} / ${total}`,
    /** The pick list's bulk actions; both act on the rows the filter leaves on screen. */
    groupImportSelectAll: "全选",
    groupImportSelectNone: "全不选",
    /** The filter box over a long pick list: its placeholder and its accessible name. */
    groupImportFilter: "按模型 id 筛选",
    groupImportNeedUrl: "请先填写有效的 base URL（http/https）",
    groupImportKeyHint: "该端点的 API key（URL 不是厂商官方地址时必填）",
    groupImportListing: "正在获取模型列表…",
    groupImportSaving: (n: number): string => `正在导入 ${n} 个模型…`,
    groupImportUnsupported: "该协议不支持列出模型，请手动添加",
    groupImportFailed: "获取模型列表失败",
    groupImportEmpty: "该端点没有可导入的模型",
    groupImported: (added: number, skipped: number): string =>
      skipped > 0 ? `已导入 ${added} 个模型，跳过 ${skipped} 个条目` : `已导入 ${added} 个模型`,
    groupNameLabel: "分组名",
    groupNameHint: "小写字母 / 数字开头，可含 - 与 _",
    groupNameInvalid: "分组名只能用小写字母、数字、- 与 _（首字符为字母或数字），长度不超过 32",
    groupNameExists: "该分组名已被内置分组或既有条目占用",
    groupEmptyHint: "该分组暂无模型，点「添加模型」创建",
    deleteGroup: "删除分组",
    deleteGroupTitle: "删除分组",
    deleteGroupConfirm: (label: string, n: number): string =>
      `确定删除分组「${label}」？组内 ${n} 个模型及其 API key 配置将一并移除。`,
    groupDeleted: (n: number): string => `已删除分组（${n} 个模型）`,
    searchPlaceholder: "搜索模型：id / 名称 / 厂商",
    noSearchResults: "没有匹配的模型",
    /** The header action that adds the catalog's presets the Project lacks — and nothing else. */
    syncNewPresets: "同步新增模型",
    /** What it does, as its tooltip and as the body of the notice's confirmation. */
    syncNewPresetsHint:
      "只补入内置目录里缺失的预置模型；已有的模型、你自己添加的模型、分组设置与 API key 一概不动",
    presetsAdded: (n: number): string => `已新增 ${n} 个预置模型`,
    presetsNone: "没有新的预置模型",
    /** The header action that resets the model configuration to a new Project's, keeping only API keys, behind a danger confirmation. */
    restoreDefaults: "恢复默认",
    restoreDefaultsTitle: "恢复默认模型设置",
    /** The confirmation's body: what is kept, what is reset and deleted, and that it is final. */
    restoreDefaultsBody:
      "只保留 API key，其他模型设置全部恢复为内置默认，你添加的模型和分组都会被删除。此操作不可撤销。",
    restoredDefaults: "已恢复默认模型设置",
    /**
     * The header's "Create with AI" entry: the dialog's title and lead, the prompt box's
     * placeholder, the examples and the fixed instruction tail. The tail
     * follows the penguin-config skill — one `penguin config model add` per model with
     * `--provider` mandatory, the config file never touched by hand, `penguin config model list`
     * at the end — and carries the Project id and the data root, which the CLI would otherwise
     * take from its own defaults (the harness strips `PENGUIN_HOME` from a command's
     * environment, so the CLI's default root is not the one the server runs on).
     */
    aiAddTitle: "让 AI 添加模型分组",
    aiAddIntro:
      "把模型列表页的链接或服务信息交给智能体，它会用 penguin config 命令把这些模型加为一个分组。能直接列出模型的 OpenAI 兼容端点，用「新增分组 → 导入模型」更快。",
    aiAddPlaceholder: "粘贴模型列表页的 URL，或描述要接入的服务（网关地址、鉴权方式、模型 id）…",
    aiAddExamples: [
      {
        key: "openrouter",
        label: "OpenRouter 热门模型",
        description: "读取模型列表页，加为一个自建分组",
        prompt:
          "把 https://openrouter.ai/models 上的热门模型加为一个自建分组（先问我要 API key）。",
      },
      {
        key: "vllm",
        label: "自建 vLLM 服务",
        description: "OpenAI 兼容端点加指定的模型 id",
        prompt:
          "接入我自建的 vLLM 服务 http://10.0.0.5:8000/v1，模型 id 为 qwen3-32b，加为一个 vllm 分组。",
      },
      {
        key: "ollama",
        label: "本机 Ollama",
        description: "把本机已有的模型加为一组",
        prompt: "把本机 Ollama（http://localhost:11434）上已有的模型加为一个 ollama 分组。",
      },
      {
        key: "deepseek",
        label: "DeepSeek 官方模型",
        description: "加进 deepseek 分组并设为默认",
        prompt: "把 DeepSeek 官方的 deepseek-v4-pro 加进 deepseek 分组并设为默认模型。",
      },
    ],
    aiAddTail: (projectId: string): string =>
      [
        "请使用 penguin-config 技能完成上面的配置：",
        "- 下面每条命令都要带 `--root <数据根目录>`，即环境信息中 App Data Dir 的上级目录。命令的环境里没有这个值，不带 `--root` 会配置到另一个数据根目录，本 Project 什么也拿不到。",
        `- 每个模型执行一次 \`penguin config model add --provider <分组名> --model-id <上游模型 id> --project-id ${projectId} --root <数据根目录> [--base-url <端点>] [--client-type openai] [--api-key <key>] [--context-window <n>] [--price-cache-read <n> --price-cache-write <n> --price-output <n>]\`：\`--provider\` 必填，\`--model-id\` 用网关自己的模型 id；OpenAI 兼容端点加 \`--client-type openai --base-url <端点>\`。`,
        "- 来源是网页时先抓取页面：优先加我点名的模型，没有点名就选最常用的，最多 10 个左右。",
        "- 需要 API key 而我没给时只问我一次；我不提供就把 key 留空，并告诉我到模型库页补填。",
        "- 不要读取或改动 .project_config.toml，配置只经 penguin 命令。",
        `- 最后运行 \`penguin config model list --project-id ${projectId} --root <数据根目录>\` 把结果列给我。`,
      ].join("\n"),
    /** Penguin Go's "Sync models" adds missing models and refreshes existing prices and promotions; names only the non-zero counts (both zero is `platformUpToDate`). */
    platformSyncResult: (added: number, updated: number): string => {
      if (added === 0) return `已更新 ${updated} 个模型`;
      if (updated === 0) return `已新增 ${added} 个模型`;
      return `已新增 ${added} 个模型，更新 ${updated} 个模型`;
    },
    platformUpToDate: "已是最新",
    homepage: "模型主页",
    speedTest: "测速",
    /** The same icon button while its group's run is going: stops after the probe in flight. */
    speedTestStop: "停止测速",
    speedTestTitle: "分组测速",
    speedTestConfirm: (n: number): string =>
      `将对该分组的 ${n} 个模型逐个发起一次真实请求,测量首 token 延迟(TTFT)与输出速率(TPS),会消耗少量 API 额度。是否继续?`,
    speedTestStart: "开始测速",
    speedPending: "测速中…",
    speedFailed: "测速失败",
    ttftTitle: "首 token 延迟(TTFT)",
    tpsTitle: "输出速率(TPS)",
    modelCount: (n: number): string => `${n} 个模型`,
    modelId: "模型 ID",
    modelIdHint: "上游 API 使用的模型 id，如 gpt-5.5",
    displayName: "模型名称",
    displayNameHint: "留空则展示模型 ID",
    providerGroup: "分组",
    contextWindow: "上下文窗口",
    /** Unit suffix shown inside the right edge of the context-window / max-output-length inputs. */
    tokenUnit: "Token",
    contextWindowHint: "留空表示未知",
    maxTokens: "最大输出长度",
    /** Placeholders cannot scroll, so this must fit the half-width box; the full guidance is the input's title tooltip (the owner prefers no visible hint line — saves vertical space). */
    maxTokensHint: "留空沿用 Agent 设置",
    maxTokensTitle:
      "按模型限制单次请求的最大输出 Token 数；留空沿用 Agent 设置，小上下文模型建议调低",
    maxTokensInvalid: "必须为正整数",
    clientTypeLocked: (t: string): string => `协议：${t}（沿用原配置，不可修改）`,
    /** Protocol selector (custom / user-defined groups): MMSP's generic protocol clients. Protocol names are proper nouns, identical in both locales. */
    protocol: "接口协议",
    protocolNames: {
      "openai-responses": "OpenAI Responses",
      "ant-messages": "Anthropic Messages",
      "openai-chat": "OpenAI Chat Completions",
      "google-genai": "Google GenAI (generateContent)",
      mmsp: "MMSP",
    } satisfies Record<ProtocolClientType, string> as Record<string, string | undefined>,
    /** Hover title on the in-field protocol picker (the base URL field's right-edge suffix). */
    protocolTriggerTitle: (name: string): string => `接口协议：${name}。点击可更换。`,
    /** Suffix placeholder while no protocol is selected — 不显示任何协议名，避免看起来已选好。 */
    protocolUnset: "选择协议",
    /** Detect button at the base URL field's top-right. */
    detectProtocol: "检测协议",
    /** Hover title on the detect button. */
    detectProtocolHint: "探测 base URL，采用它实际提供的协议",
    detecting: "检测中…",
    /** Success toast；协议本身随后显示在 base URL 输入框的后缀处。 */
    detectedProtocol: (name: string): string => `检测到 ${name} 协议，已应用`,
    /** Success toast when the probe answered on a tidied-up base URL, which the field now holds. */
    detectedProtocolAndUrl: (protocol: string, url: string): string =>
      `已检测为 ${protocol}，base URL 已整理为 ${url}`,
    /** The ONE failure toast: 所有失败情形共用，只讲用户能动手改的两件事。 */
    detectFailedBody: "无法检测接口协议，请检查 API Key 与 base URL。",
    /** The vision probe learned nothing (auth, network, an unrelated 400): not a protocol problem, so it must not send the reader to the key or the URL. */
    detectVisionFailed: "无法判断该模型是否接受图片输入，视觉保持不变",
    /** 保存时检测无结果：按兼容协议继续保存。 */
    detectFellBack: "未检测到协议，已按 OpenAI Chat Completions 保存",
    /** Add-dialog note for custom / user-defined groups (protocol selectable): replaces the fixed-OpenAI wording. */
    addProtocolHintDetect:
      "可在 base URL 输入框右端的后缀处手动选择接口协议（OpenAI Responses / Anthropic Messages / OpenAI Chat Completions / Google GenAI / MMSP），也可点“检测协议”探测端点是否为前三种之一；未选协议时保存会先自动检测",
    /** Switch label only — the dialog carries no explanation text for it (per owner). */
    vision: "支持视觉",
    /** Detect action beside the vision switch. */
    detectVision: "检测",
    detectingVision: "测试中…",
    detectVisionHint: "发送一张极小的测试图片，判断该模型是否接受图片输入(会消耗 API Key 额度)",
    detectVisionNeedsId: "请先填写模型 id，再进行检测。",
    detectVisionOk: "该模型接受图片输入，已开启视觉",
    detectVisionNo: "该模型不接受图片输入，视觉保持关闭",
    /** Shown only while the vision switch is OFF: images are then read via the configured vision proxy model (read_file hands them to it). */
    visionOffProxyHint: "使用视觉代理模型读图",
    /** Switch label for the per-model fast mode (the provider's premium faster serving tier); the switch is only rendered for models whose MMSP client can carry the parameter. */
    fastMode: "快速模式",
    /** Shown while the fast-mode switch is ON (and as the label's hover title): what it buys, and that the recorded prices do not follow the premium rate. */
    fastModeHint: "输出更快，按厂商的溢价档位计费；成本中心仍按条目记录的标准单价统计",
    /** Amber line under an ON switch on a model whose client rejects the parameter (a hand-edited config or a renamed id): the switch stays visible only so it can be turned off. */
    fastModeUnsupported: "该模型不支持快速模式，请关闭，否则请求会失败",
    /** Accessible name of the warning dialog raised when the fast-mode switch is turned ON. */
    fastModeConfirmTitle: "开启快速模式",
    /** Body of that warning: premium billing, and that the recorded prices do not follow it. */
    fastModeConfirmBody:
      "快速模式按厂商的溢价价目计费（MiniMax 为标准价的 1.5 倍，OpenAI 与 Anthropic 另有溢价价目表）。条目记录的按 Token 单价不会随之调整，成本中心会低估这部分用量。",
    /** Extra paragraph shown only for Anthropic-protocol models: fast mode there is a gated research preview. */
    fastModeConfirmPreview:
      "Anthropic 的快速模式目前是限量的 research preview：在你的组织获得授权之前，请求会返回 429 限流错误。",
    /** Badge on a model row whose fast mode is on: a standing premium-billing choice should be visible without opening the dialog. */
    fastModeBadge: "快速",
    visionBadge: "视觉",
    /** Light-yellow badge on zero-cost models (all three price buckets 0, e.g. the :free variants and openrouter/free). */
    freeBadge: "免费",
    /**
     * Caption above a provider group the catalog marks as recommended. It travels with the
     * group, so a user who drags that group elsewhere still sees why it is called out.
     */
    recommendedGroup: "官方推荐",
    /** A group header's favourite star: its name (aria-pressed carries the state), and the hint while a favourite. */
    pinGroup: "收藏",
    unpinGroup: "取消收藏",
    /** The bar that folds the groups that are not favourites, naming how many it holds. */
    foldedGroups: (n: number): string => `其余 ${n} 个分组`,
    /** Badge on a row the seller is currently discounting: the rate off its list price. */
    discountBadge: (pct: number): string => `省 ${pct}%`,
    discountTitle: (pct: number): string => `促销价：已在牌价基础上打 ${pct}% 折扣`,
    /**
     * Same badge as a flat promotion; only the explanation differs, because this rate comes and
     * goes with the clock. `peak` is the row's own schedule (see peakWindows), so each seller's
     * peak hours are the ones named.
     */
    offPeakTitle: (pct: number, peak: PeakWindows): string => {
      const day = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
      const days = peak.everyDay
        ? "每天"
        : peak.days
            .map(([from, to]) => (from === to ? day[from - 1] : `${day[from - 1]}至${day[to - 1]}`))
            .join("、");
      const hours = peak.hours.map(([from, to]) => `${from}:00–${to}:00`).join("、");
      return `空闲时段价：比牌价低 ${pct}%。高峰时段按牌价计费——北京时间${days} ${hours}`;
    },
    visionModelBadge: "视觉代理",
    /** Card's right-edge figure: what this model has spent over its whole life. The unit stays English and is abbreviated the way the rest of the page abbreviates it — `tok/s`, `/M tok`. */
    usedTokens: (v: string) => `${v} toks`,
    usedTokensTitle: "该模型累计消耗的 Token（不限时间范围）",
    setVisionModel: "设为视觉代理模型",
    visionModelHint: "供不支持图片的模型在 read_file 读图时代读",
    priceUnitShort: "/M tok",
    testConnection: "测试连通性",
    testing: "测试中…",
    testOk: (ms: number): string => `连通正常（${ms} ms）`,
    testFailed: (msg: string): string => `连通失败：${msg}`,
    priceCacheRead: "缓存命中价格",
    priceCacheWrite: "缓存未命中价格",
    priceOutput: "输出价格",
    /** The price fields' placeholder: a model with no prices is left out of every cost (the three are filled together or not at all). */
    priceBlankHint: "留空则不计算费用",
    /** Line under the model dialog's price fields on a row with a running promotion: the fields hold the list price, and changing it cancels the promotion. */
    promotionPriceHint: (pct: number): string =>
      `此处为牌价，当前促销在此基础上省 ${pct}%；修改价格会取消促销`,
    currency: "币种",
    currencyUsd: "美元 $",
    currencyCny: "人民币 ¥",
    apiKey: "API key",
    apiKeyKeepHint: "留空保留现有 key",
    apiKeyEnvHint: (envKey: string): string => `留空则使用环境变量 ${envKey}`,
    /** The API key placeholder where nothing covers a blank field: no stored key, no group key that reaches the model, no environment variable the server reports set. */
    apiKeyEnterHint: "请填写 API key",
    /** The API key placeholder where a blank key is called without one: an open MMSP server or a vLLM server, with no stored key, group key or set variable. */
    apiKeyKeylessHint: "留空则不使用 API key",
    keyConfigured: "已配置 key",
    clearApiKey: "清除已存 API key",
    baseUrl: "自定义 base URL",
    /** Hover title for the base URL field: explains the in-field suffix (the protocol path the client appends to the base URL); for custom groups that suffix is also the protocol picker. */
    baseUrlSuffixTitle: "客户端会在 base URL 后追加字段右侧的协议路径",
    baseUrlRequired: "必须填写 base URL",
    /** A base URL that is set but is not an absolute http(s) URL (the group settings refuse to save it). */
    baseUrlInvalid: "base URL 须为以 http:// 或 https:// 开头的完整地址",
    contextWindowDefaultHint: (n: number): string => `留空按 ${n} 计`,
    confirmDeleteTitle: "删除模型",
    confirmDelete: (name: string): string =>
      `确定删除「${name}」？该模型的配置与 API key 将一并移除。`,
    getApiKey: "前往密钥管理",
    getModelIds: "获取模型 id",
    /** The group settings' link to the vendor's model list (the catalog's modelsUrl). */
    modelList: "前往模型列表",
    // —— The gear at the end of every group header: the group's sort, then its settings ——
    /** The gear's accessible name (followed by the group's name). */
    groupSettings: "设置",
    /** The gear's hover hint, naming how the group's models are ordered now. */
    groupMenuTitle: (sort: string): string => `设置 · 排序：${sort}`,
    /** The gear menu's first section: how the group's models are ordered (radio rows). */
    sortHeading: "排序",
    /** The three orders; price is the blended rate billed right now. */
    sortModes: {
      "price-asc": "价格（从低到高）",
      "price-desc": "价格（从高到低）",
      name: "名称（A→Z）",
    } satisfies Record<ModelGroupSort, string>,
    /** The gear menu's last row, under the sort (owner only): opens the group settings dialog. */
    groupSettingsEntry: "分组设置…",
    groupSettingsTitle: (label: string): string => `${label} 分组设置`,
    /** The clear box under a stored group key. */
    clearGroupKey: "清除分组密钥",
    /** The base URL placeholder where no group setting fills a blank field and none is required; it names no URL. */
    baseUrlDefault: "留空使用默认 base URL",
    /** The base URL placeholder where the field is required and empty: a blank one cannot be saved. */
    baseUrlEnterHint: "请填写 base URL",
    /** The group settings' Detect while neither the field nor the group holds a base URL. */
    detectNeedsBaseUrl: "先填写 base URL",
    /** The protocol menu's first row in the group settings: the group sets none. */
    protocolNone: "未设置",
    /** Its second line on a built-in group: a model with no protocol of its own is routed by its id. */
    protocolRoutedById: "按模型 id 路由",
    /** Its second line on custom and user-defined groups, where each model keeps its own. */
    protocolEachModel: "由各模型自行设置",
    /** The model dialog's protocol menu row that drops a model's own protocol and follows its group. */
    protocolFollowGroup: "跟随分组",
    /** Under the group settings' base URL where the group's protocol is fixed (Penguin Go), in place of the protocol menu. */
    protocolFixedHint: (group: string, protocol: string): string => `${group} 固定使用 ${protocol}`,
    /** A model dialog's API key or base URL placeholder where the group's setting covers a blank field (no value after it). */
    inheritFromGroup: "留空继承分组设置",
    /** The API key placeholder where the group holds a key but the model's own base URL is on another origin, so the key is not sent there. */
    keyNotReachedNote: "分组密钥不适用：该模型的 base URL 不在分组端点上",
    /** The model dialogs' fold holding the fields a model rarely changes. */
    details: "详细配置",
    /** The card's hover note on a key that is the group's rather than the model's own. */
    keyFromGroup: "继承分组密钥",
    // Authorizing a key with the provider (a group header action): the whole PKCE flow runs on
    // the server, and the page only ever holds an opaque flow id and its status.
    oauthKey: "连接",
    /** The group's connection: whether it holds a stored key, however that key got there. Connected is a menu for the owner. */
    connectedStatus: "已连接",
    notConnectedStatus: "未连接",
    /** The Connected menu's rows: Penguin Go's platform catalog sync, the connect flow again, and clearing the group key. */
    syncModels: "同步模型",
    reconnect: "重新连接",
    disconnect: "断开连接",
    disconnectConfirm: (label: string): string =>
      `断开 ${label}？将删除分组密钥；使用分组密钥的模型将无法调用，单独设置了 key 的模型不受影响。`,
    disconnected: (label: string): string => `已断开 ${label}`,
    /**
     * The question after connecting TokenDance or Penguin Go, when the Project's default model is
     * in another group (`current`, modelInGroup's answer) or unset: make that group's DeepSeek
     * V4.1 Flash (`model`, its name alone) the default? The unset case's dialog name is
     * confirmDefaultTitle.
     */
    connectDefaultSwitchTitle: "更换默认模型",
    connectDefaultOffer: (group: string, current: string, model: string): string =>
      `已连接 ${group}。当前默认模型 ${current} 不在这个分组里，要换成 ${model} 吗？更换后，新建的 Session 将默认使用它。`,
    connectDefaultOfferUnset: (group: string, model: string): string =>
      `已连接 ${group}。要把 ${model} 设为默认模型吗？新建的 Session 将默认使用它。`,
    connectDefaultSwitch: "更换",
    connectDefaultKeep: "保持不变",
    connectDefaultSet: "设为默认",
    connectDefaultNotNow: "暂不设置",
    /** A model named in a sentence where several groups sell the same one. */
    modelInGroup: (name: string, group: string): string => `${name}（${group}）`,
    /**
     * A group's account balance in its header (and pinned beside the user name): the sentence
     * spoken behind the amount names the group, the vendor's own figures and the time of the
     * reading. `amounts` and `time` are already formatted.
     */
    balanceTitle: (label: string, amounts: string, time: string): string =>
      `${label} 余额 ${amounts}，查询于 ${time}`,
    /** The balance menu's re-read (skips the server's cache). */
    balanceRefresh: "更新余额",
    /** The balance menu's last line: when the balance was read (`time` is YYYY-MM-DD HH:mm, local). */
    balanceUpdatedAt: (time: string): string => `更新于：${time}`,
    /** The same line, and the spoken sentence, when no balance could be read. */
    balanceFailed: (reason: string): string => `更新失败：${reason}`,
    /** Added to the tooltip when the vendor says the account cannot make requests (DeepSeek's is_available). */
    balanceUnavailable: "账户当前不可用，余额可能不足",
    /** Why no balance could be read, by the server's code: the reason after balanceFailed's prefix. */
    balanceErrors: {
      no_key: "没有可用的 API key",
      upstream_failed: "服务商没有返回余额",
      unsupported: "该分组不支持查询余额",
    } as Record<string, string | undefined>,
    /** Appended when the vendor answered with an HTTP error. */
    balanceStatus: (status: number): string => `（HTTP ${status}）`,
    /** The balance menu's pin: keeps it beside the user name at the sidebar's bottom-left, one at a time. */
    pinBalance: "置顶至左下角",
    unpinBalance: "取消置顶",
    /** The banner above every group: TokenDance's own connect flow, pitched as the way to skip keys. */
    tokenDanceBanner: "连接 TokenDance 钱包，无需手动配置模型密钥",
    oauthTitle: (label: string): string => `从「${label}」授权新建 API key`,
    oauthIntro: (label: string, n: number): string =>
      `将在你的 ${label} 账户下新建一个 API key，设为该分组的分组密钥，${n} 个模型使用它；单独设置了密钥的模型不受影响。`,
    oauthAuthorize: "打开授权页",
    oauthWaiting: "等待在新标签页中完成授权…",
    /**
     * The dialog's own report once the key has landed. It says the provider as well as the
     * count, because the user is reading it after a trip to another tab and may not remember
     * which authorization they just finished.
     */
    oauthAppliedBody: (provider: string, n: number): string =>
      `已完成授权：已为「${provider}」配置分组密钥（${n} 个模型使用），可以直接使用了。`,
    oauthManualSwitch: "授权页跳不回来？改为手动填写授权码",
    oauthCallbackSwitch: "改回自动跳转",
    oauthCallbackUnreachable:
      "授权页无法跳回这台机器，请打开授权页后粘贴页面上显示的一次性授权码。",
    oauthStalled: "已从授权页返回，但还没收到授权结果。授权页可能没能跳回来。",
    oauthStalledAction: "改为手动填写授权码",
    oauthManualHint: "先打开授权页，再把页面上显示的一次性授权码粘贴到这里。",
    oauthCodeLabel: "授权码",
    oauthSubmitCode: "提交授权码",
    oauthTimedOut: "没有等到授权结果。可以改为手动填写授权码，或重新开始。",
    oauthRetry: "重新开始",
    oauthErrors: {
      invalid_request: "授权请求被拒绝，请重新开始。",
      code_rejected: "该授权已失效：可能已过期或被用过，请重新开始。",
      upstream_failed: "供应商没有返回可用的 key，请重新开始。",
      unreachable: "连不上供应商，请检查网络后重新开始。",
      apply_failed: "key 已创建但未能保存。请重新授权，并到供应商控制台删掉那个没用上的 key。",
    },
    platformKeyIntro: (n: number): string =>
      `授权后会自动获取一个 Penguin Go API key，设为该分组的分组密钥，${n} 个模型使用它；单独设置了密钥的模型不受影响。`,
    platformKeyAppliedBody: (n: number): string =>
      `已完成授权：已为「Penguin Go」配置分组密钥（${n} 个模型使用），可以直接使用了。`,
    platformKeyStarting: "正在创建授权请求…",
    platformKeyApplying: "授权已完成，正在写入模型组…",
    platformKeyErrors: {
      unreachable: "无法连接 Penguin Go，请检查网络后重新开始。",
      upstream_failed: "Penguin Go 未能完成授权，请重新开始。",
      invalid_key: "Penguin Go 未返回可用的 API key，请重新开始。",
      expired: "授权已过期，请重新开始。",
      locked: "授权已锁定，请重新开始。",
      already_delivered: "该授权结果已经交付，请重新开始。",
      apply_failed: "API key 已取得，但未能写入模型组。可以直接重试，无需再次授权。",
    },
    // ModelScope goes through an authorization bridge: the harness never talks to ModelScope
    // directly; the bridge exchanges its client secret for an api-inference token. The access
    // token is written as the group key; the refresh token stays in the server's DB.
    modelScopeKeyIntro: (n: number): string =>
      `授权后会自动获取一个魔搭 API token，设为该分组的分组密钥，${n} 个模型使用它；单独设置了密钥的模型不受影响。后续请求会在服务端静默续期，连续续期失败时会提示你重新授权。`,
    modelScopeKeyAppliedBody: (n: number): string =>
      `已完成授权：已为「魔搭」配置分组密钥（${n} 个模型使用），可以直接使用了。`,
    modelScopeKeyErrors: {
      unreachable: "无法连接授权中转层，请检查网络后重新开始。",
      upstream_failed: "中转层未能完成授权，请重新开始。",
      invalid_key: "中转层未返回可用的 API token，请重新开始。",
      expired: "授权已过期，请重新开始。",
      locked: "授权已锁定，请重新开始。",
      already_delivered: "该授权结果已经交付，请重新开始。",
      apply_failed: "API token 已取得，但未能写入模型组。可以直接重试，无需再次授权。",
    },
    // Providers with separate domestic / international endpoints: note on the default
    // endpoint used when left blank via env var (the other side's key needs an explicit
    // base URL). Written to match the defaults MMSP's Z.AI and Moonshot clients carry; rendered
    // wherever the env fallback hint appears.
    providerEnvNotes: {
      zhipu:
        "缺省端点为 Z.AI 国际版（api.z.ai）；智谱开放平台（bigmodel.cn）的 key 需在环境中同时设置 ZAI_BASE_URL=https://open.bigmodel.cn/api/paas/v4，或在此填写 key 并填该 base URL",
      moonshot:
        "缺省端点为国内版（api.moonshot.cn）；platform.kimi.com（国际）的 key 需在环境中同时设置 MOONSHOT_BASE_URL=https://api.moonshot.ai/v1，或在此填写 key 并填该 base URL",
    } as Record<string, string | undefined>,
    envBaseUrlNote: (defaultBaseUrl: string, envBaseUrlKey: string): string =>
      `请求发往 ${defaultBaseUrl}；环境里设置了 ${envBaseUrlKey} 时改发往该地址`,
    confirmVisionModelTitle: "设为视觉代理模型",
    confirmVisionModel: (name: string): string =>
      `确定把「${name}」设为视觉代理模型？不支持图片的模型用 read_file 读图时将由它代读。`,
    /** The add-model dialog's footer verb (the settings dialog's is the common Save). */
    addAction: "添加",
    /** A save that changes a promoted row's price or identity: the server then drops the promotion. */
    confirmCancelPromotionTitle: "取消促销",
    confirmCancelPromotion: (name: string, pct: number): string =>
      `保存后「${name}」当前省 ${pct}% 的促销将被取消：修改价格或模型标识会结束促销。确定保存？`,
    confirmDefaultTitle: "设为默认模型",
    confirmDefault: (name: string): string =>
      `确定把「${name}」设为默认模型？新建的 Session 将默认使用它。`,
    default: "默认",
    setDefault: "设为默认模型",
    remove: "删除模型",
    readOnlyHint: "member 只读；模型与 credential 修改仅 owner 可执行",
    empty: "尚未配置任何模型",
    noKey: "未配置 key",
    /**
     * Model dialog credential slot: sits where a stored key shows its created-at line. It
     * names no variable — the slot next to it already shows that variable's value masked,
     * which is what identifies the key to the reader.
     */
    readFromEnv: "读取自环境变量",
    /** Model picker's footer toggle: lists the models hidden by the configured-key filter. */
    showModelsWithoutKey: (n: number): string => `显示未配置 key 的模型（${n} 个）`,
    modelIdExists: "该模型 id 已存在",
    pricingAllOrNone: "三项价格需一并填写",
    pricingInvalid: "必须为数字",
    contextWindowInvalid: "必须为数字",
  },

  memory: {
    desc: "跨 Session 的长期记忆（存于 agent_state/memory/）：agent 会在对话中自行记下值得保留的信息，你也可以直接让它记住某件事。用户记忆对本 Agent 的所有会话生效，工作区记忆按工作区隔离；记忆修改在对话中由 agent 完成。关闭开关只停止使用记忆，不删除任何文件。",
    enable: "启用记忆",
    userScope: "用户记忆",
    templateMissing: "提示词模板中没有 {{MEMORY}} 占位符，记忆不会进入上下文。",
    insertPlaceholder: "插入 {{MEMORY}} 占位符",
    insertPlaceholderDone: "已插入",
    promptSection: "记忆提示词",
    promptSectionHint:
      "注入模板 {{MEMORY}} 占位符的内容。主提示词每个会话都注入；工作区附加段仅在持久工作区的会话中追加。",
    promptLabel: "主提示词",
    workspacePromptLabel: "工作区附加段",
    /**
     * Memory-prompt placeholder reference; a chip inserts into whichever field was focused
     * last. The two indexes plus the workspace directory — the user directory stays a literal
     * pattern in the prompt, resolvable from the Environment section.
     */
    promptPlaceholders: [
      [
        "{{USER_MEMORY_INDEX}}",
        "用户记忆索引 MEMORY.md 的内容（最多注入 200 行、总计 25000 字符）",
      ],
      [
        "{{WORKSPACE_MEMORY_INDEX}}",
        "当前工作区记忆索引的内容（最多注入 200 行、总计 25000 字符）；仅在工作区附加段生效",
      ],
      ["{{WORKSPACE_MEMORY_DIR}}", "当前工作区记忆目录的绝对路径；仅在工作区附加段生效"],
    ],
    insertToken: "插入到光标处",
    itemCount: (n: number): string => `${n} 条`,
    emptyScope: "这个工作区还没有记忆——agent 会在会话中自行记下值得保留的信息",
    emptyUserScope: "还没有用户记忆——在对话里说「记住……」即可让 agent 保存",
    add: "添加",
    /** Accessible name for the group header's add entry, which drops its visible label on a narrow row. */
    addScopeLabel: (scope: string): string => `向${scope}添加`,
    addTitle: "添加记忆",
    addWhy: "记忆整理由 agent 在对话中完成：填写内容后打开新对话，由 agent 整理保存。",
    addContentLabel: "要记住的内容或来源",
    addContentPlaceholder: "粘贴要记住的内容，或文件路径 / 链接",
    /** Prefilled draft for the add-via-chat flow, per scope kind; the required content follows on the next line. */
    addPromptLead: {
      user: "请把下面的内容整理成记忆，存入用户记忆：",
      workspace: "请把下面的内容整理成记忆，存入这个工作区的记忆：",
    },
    view: "查看",
    edit: "编辑",
    editTitle: "编辑记忆",
    editWhy:
      "内容修改由 agent 在对话中完成：确认引导语后打开新对话，agent 会同步更新记忆文件与 MEMORY.md 索引。",
    editRequirementLabel: "修改要求",
    editRequirementPlaceholder: "描述要怎么改，跳转后可在对话中补充",
    editPromptLabel: "引导语预览",
    editCopyPrompt: "复制 Prompt",
    editOpenChat: "打开新对话",
    delete: "删除",
    deleteTitle: "删除这条记忆？",
    deleteConfirm: (name: string): string =>
      `将删除「${name}」并移除 MEMORY.md 中对应的索引行。此操作不可恢复。`,
    deleteWithFilesConfirm: (name: string, files: number): string =>
      `将删除「${name}」、它附带的 ${files} 个文件，并移除 MEMORY.md 中对应的索引行。此操作不可恢复。`,
    deleteDone: "已删除",
    /** Count of the files a memory keeps in its folder, beside its title. */
    fileCount: (n: number): string => `${n} 个文件`,
    keptFiles: "文件",
    keptFilesHint:
      "这条记忆在同名文件夹里附带的文件：Agent 反复使用的脚本及其所需文件，正文写明各自的用途与运行方式。该 Agent 此后的每个会话都可能经 shell 运行它们，受该会话的沙盒与审批约束；Project 的每位成员都能读到它们。依赖某个脚本之前，先看看它的内容。",
    orphanFiles: "不属于任何记忆的文件",
    orphanFilesHint:
      "旁边没有同名记忆的文件夹，多半是记忆删除后留下的。其中的文件列在这里，不会被隐藏；可以在这里删除，或请 Agent 整理。",
    backToMemory: (title: string): string => `返回「${title}」`,
    deleteFileTitle: "删除这个文件？",
    deleteFileConfirm: (path: string): string =>
      `将删除 ${path}。记忆正文中对它的说明不会随之删去。此操作不可恢复。`,
    /** Prefilled draft for the edit-via-chat flow; the user completes the trailing requirement line before sending. */
    editPromptLead: (title: string): string => `请帮我更新一条记忆：${title}`,
    editPromptTail: "修改要求：",
    exportScope: "导出",
    exportScopeHint: "将该组的文件夹（全部记忆、各自附带的文件与 MEMORY.md）下载为一个 zip",
    exportScopeLabel: (scope: string): string => `导出${scope}`,
    importScope: "导入",
    importScopeHint: "从导出的 zip 恢复记忆到该组",
    importScopeLabel: (scope: string): string => `导入到${scope}`,
    importTitle: "导入记忆",
    importWhy:
      "读取从本 agent 或其他 agent 导出的一组记忆：该组文件夹的 zip，含这组记忆、各自附带的文件与 MEMORY.md 索引。早先版本导出的 JSON 文件照样可以导入。",
    importModeLabel: "当这一组里已有同名记忆时",
    importModeSkip: "保留现有的这条",
    importModeSkipHint: "只添加这一组还没有的记忆，不会丢失任何现有内容。",
    importModeOverwrite: "改用文件里的版本",
    importModeOverwriteHint:
      "采用文件版本的记忆，其附带的文件也换成文件里的；文件中没有的记忆保持不变。",
    importModeReplace: "整组替换",
    importModeReplaceHint:
      "文件中没有的记忆连同附带的文件将被删除，不属于任何记忆的文件夹也一并删除。",
    importAction: "导入",
    importInvalidFile: "这个文件不是记忆导出文件。",
    importEmptyFile: "这个文件里没有记忆。",
    importConfirmTitle: "确认导入",
    importWillOverwrite: (names: string[]): string =>
      `将覆盖 ${names.length} 条记忆：${names.join("、")}`,
    importWillRemove: (names: string[]): string =>
      `将删除 ${names.length} 条记忆：${names.join("、")}`,
    importWillReplaceIndex: "这一组的 MEMORY.md 索引将被替换。",
    importIrreversible: "此操作不可恢复。",
    importDone: (added: number, overwritten: number, removed: number): string =>
      `已导入：新增 ${added} 条，覆盖 ${overwritten} 条，删除 ${removed} 条`,
    importNothingNew: "没有可导入的内容——文件里的记忆这一组都已经有了",
  },

  vault: {
    desc: "本 Agent 专属的环境变量（存于 agent_state/.vault.toml）：键值对注入其 shell 命令（exec_command）的子进程环境；键名会告知模型，值不进入模型上下文。子 Agent 使用各自的保险柜，不继承。保存后自下一个任务起生效（进行中的任务不受影响）。",
    key: "键名",
    value: "值",
    valueMasked: "值（掩码）",
    add: "添加",
    addTitle: "添加环境变量",
    remove: "删除",
    deleteTitle: "删除环境变量",
    deleteConfirm: (key: string): string => `确认删除环境变量「${key}」？值不可恢复。`,
    overwriteTitle: "覆盖已有环境变量",
    overwriteConfirm: (key: string): string => `「${key}」已存在，保存将覆盖原值且不可恢复。`,
    empty: "尚未配置任何环境变量",
    readOnlyHint: "member 只读；Vault 修改仅 owner 可执行",
    keyHint: "字母、数字与下划线，不能以数字开头",
    keyInvalid: "键名不合法：仅字母、数字与下划线，且不能以数字开头",
    /**
     * The tab's "add with AI" entry: the dialog's title and lead (an honest warning — a value
     * typed into the prompt reaches the provider, the Trace and the agent's own command line),
     * the prompt box's placeholder, the examples and the fixed instruction tail. The examples obey
     * that lead: the key-names-only ask comes first and none of them puts a secret in the prompt,
     * both pinned by create-with-ai-surfaces.test.ts. The tail is fed the target agent and Project
     * because the prompt goes to the Project's default agent, which is not necessarily the agent
     * whose vault this is; it names the data root for the same reason the models tail does.
     */
    aiAddTitle: "让 AI 添加密钥",
    aiAddIntro:
      "写进提示词的密钥值会发给模型服务商、写入对话记录（Trace），还会出现在智能体执行的命令里。更稳妥的做法是让 AI 只创建键名并告诉你用途，值在保险柜里手动填写。",
    aiAddPlaceholder: "让它检查这个智能体需要哪些 API key，或说明要建哪些键名…",
    aiAddExamples: [
      {
        key: "audit",
        label: "盘点这个智能体需要的 key",
        description: "先建键名，值稍后手动填",
        prompt:
          "检查这个智能体已安装的技能需要哪些 API key，先把键名建好，并逐个告诉我用途和申请地址——值我自己在保险柜里填。",
      },
      {
        key: "rotate",
        label: "重置一个过期 token",
        description: "把值清成占位符，新值手动填",
        prompt:
          "GH_TOKEN 已经过期，把它重置为占位值，并告诉我去哪里申请新的——新 token 我自己在保险柜里填。",
      },
      {
        key: "endpoint",
        label: "接入一个内部服务",
        description: "地址直接写入，token 留给你填",
        prompt:
          "这个智能体要访问我们内部的 Gitea（https://git.example.com）。把 GITEA_BASE_URL 设为该地址，GITEA_TOKEN 先用占位值创建，并告诉我去哪里签发 token。",
      },
    ],
    aiAddTail: (agentId: string, projectId: string): string =>
      [
        `请使用 penguin-config 技能，把上面的密钥写进智能体 ${agentId} 的保险柜（Project ${projectId}）：`,
        "- 下面每条命令都要带 `--root <数据根目录>`，即环境信息中 App Data Dir 的上级目录。命令的环境里没有这个值，不带 `--root` 会写到另一个数据根目录，这个智能体的保险柜仍然是空的。",
        `- 每个密钥执行一次 \`penguin config vault set --key <键名> --value <值> --agent-id ${agentId} --project-id ${projectId} --root <数据根目录>\`；只需创建键名时，值先填占位符 TODO，并告诉我该键的用途与申请地址。`,
        "- 不要在回复里复述任何值，不要读取 .vault.toml。",
        `- 最后运行 \`penguin config vault list --agent-id ${agentId} --project-id ${projectId} --root <数据根目录>\` 列出键名。`,
      ].join("\n"),
    /** Prompt-injection controls (toggle card / template alert / prompt editor), mirroring the memory tab's set. */
    injection: {
      enable: "启用密钥保险柜",
      templateMissing: "提示词模板中没有 {{VAULT}} 占位符，保险柜小节不会进入上下文。",
      legacyTemplate:
        "模板仍是旧版硬编码的 # Vault 段落：一键迁移会将该段落原位替换为 {{VAULT}} 占位符，措辞不变，此后可在下方编辑。",
      insertPlaceholder: "插入 {{VAULT}} 占位符",
      migrate: "迁移为 {{VAULT}} 占位符",
      promptSection: "保险柜提示词",
      promptSectionHint: "注入模板 {{VAULT}} 占位符的内容；开关关闭或模板无占位符时不注入。",
      promptLabel: "提示词",
      promptPlaceholders: [
        ["{{VAULT_KEYS}}", "保险柜键名列表（每键一行「- KEY」，仅键名，值永不注入；无键时为空）"],
      ] as ReadonlyArray<readonly [string, string]>,
    },
  },

  schedule: {
    desc: "定时任务（agent_state/schedule/*.toml）：到点自动向目标 Session 发送 prompt；文件亦可手工编辑，Web 端修改后即时生效。",
    readOnlyHint: "member 只读；定时任务修改仅 owner 可执行",
    colStatus: "状态",
    colPeriod: "周期",
    colTarget: "目标",
    colFireTimes: "下次 / 最近触发",
    colQueued: "排队",
    statusNames: {
      active: "生效",
      disabled: "停用",
      expired: "已过期",
      done: "已完成",
      missed: "已错过",
      invalid: "无效",
    } as Record<string, string>,
    queued: "排队中",
    once: "一次性",
    newSession: "新建会话",
    invalidFiles: "解析失败的文件（已跳过调度）",
    empty: "尚未配置定时任务",
    enable: "启用",
    disable: "停用",
    addTitle: "新建定时任务",
    editTitle: (name: string): string => `编辑定时任务「${name}」`,
    nameHint: "即文件名（不含 .toml），创建后不可改",
    prompt: "Prompt",
    enabled: "启用",
    startAt: "开始时间",
    endAt: "结束时间",
    period: "周期",
    periodPlaceholder: "30m / 12h / 7d，留空为一次性",
    target: "目标",
    targetNew: "每次新建会话",
    targetSession: "绑定 Session",
    sessionId: "Session",
    /** Bind-Session picker (searchable dropdown): trigger placeholder, search box, and empty states. */
    chooseSession: "选择要绑定的 Session",
    sessionSearch: "搜索标题或 Session id…",
    sessionNoMatch: "无匹配的 Session",
    sessionEmpty: "该 Agent 暂无 Session",
    workspace: "Workspace",
    model: "Model",
    modelDefault: "Project 默认",
    deleteTitle: "删除定时任务",
    deleteConfirm: (name: string): string => `确认删除定时任务「${name}」？`,
    /** Toasts after a write. A schedule fires on its own clock, so none of them mentions when a conversation picks the change up: there is nothing to pick up. */
    toastSaved: "已保存定时任务",
    toastEnabled: "已启用定时任务",
    toastDisabled: "已停用定时任务",
    /** The form's target line when it is pinned to one Session (the chat dock panel). */
    targetThisSession: "本对话",
    /** The chat dock's scheduled-tasks panel (features/schedules/schedule-panel.tsx): the current Session's tasks. */
    panelTitle: "定时任务",
    panelSubtitle: "让智能体按计划替你执行任务、发送提醒或监控更新",
    panelSearchPlaceholder: "搜索定时任务",
    filterAll: "全部",
    filterActive: "生效中",
    filterPaused: "已暂停",
    panelEmpty: "这段对话还没有定时任务",
    panelNoMatch: "没有匹配的定时任务",
    /** The panel's body on the draft page, where no Session exists yet. */
    panelDraftEmpty: "发送第一条消息后即可为这段对话安排定时任务",
    /** Accessible name of a row's overflow menu (edit / delete). */
    rowActions: "更多操作",
    /** The human schedule line under a task's name (schedule-describe.ts). */
    human: {
      everyDay: (time: string): string => `每天 ${time}`,
      /** `weekday` is the locale's short weekday name (周一 / Monday). */
      everyWeek: (weekday: string, time: string): string => `每${weekday} ${time}`,
      everyDays: (n: number, time: string): string => `每 ${n} 天 ${time}`,
      everyHours: (n: number): string => (n === 1 ? "每小时" : `每 ${n} 小时`),
      everyMinutes: (n: number): string => `每 ${n} 分钟`,
      /** A one-off task and when it fires. */
      once: (when: string): string => `一次性 · ${when}`,
      next: (when: string): string => `下次 ${when}`,
      today: (time: string): string => `今天 ${time}`,
      tomorrow: (time: string): string => `明天 ${time}`,
      /** `monthDay` is formatMonthDay's output (9月3日 / Sep 3). */
      onDate: (monthDay: string, time: string): string => `${monthDay} ${time}`,
      onDateWithYear: (year: number, monthDay: string, time: string): string =>
        `${year} 年 ${monthDay} ${time}`,
    },
    /** The "Create with AI" surfaces: the dock panel prefills this conversation's composer, the settings tab a new conversation's. */
    aiCreateTitle: "用 AI 创建定时任务",
    aiCreateInSessionDesc: "描述要安排的事，智能体会在这段对话里创建它，并确认设定的时间。",
    aiCreateDesc: "描述要安排的事，智能体会在新对话里为该 Agent 创建它，并确认设定的时间。",
    /** The in-Session dialog's lead line (replaces the kit's "in a new conversation" wording). */
    byAgentInSession: (name: string): string => `将由「${name}」在本对话中完成`,
    /** The in-Session dialog's one exit (the kit's aiCreate.editInChat opens a NEW conversation; this one fills the composer already on screen). */
    editInSession: "在本对话中编辑",
    /** Instruction tail appended to the in-Session dialog's draft (composeAiPrompt); the model binds the task to this Session. */
    aiCreateInSessionTail:
      "请把上面的请求创建为绑定到本对话的定时任务：在 agent_state/schedule/ 下写一个 TOML 文件，`session_id` 取本对话的 Session ID（见 Environment 段），文件名取有意义的英文名，设置 `start_at`；需要重复执行时写 `period`，请求有自然终点时写 `end_at`。创建后用一行确认你设定的时间安排。",
    /**
     * Instruction tail of the settings tab's dialog: the task is created for one agent, in a
     * new Session unless the user names one. The CLI form spells every flag, `--agent-id`
     * above all: the prompt runs in a conversation with the Project's default agent, so the
     * server injects THAT agent into PENGUIN_AGENT_ID, and an `add` without the flag writes
     * the task into the wrong agent's schedule directory. The TOML keys are named only in
     * the file branch, so they are never read as flags of the command beside them.
     */
    aiCreateTail: (agentId: string): string =>
      `请为 Agent「${agentId}」创建这个定时任务。可以执行 \`penguin schedule add <名称> --agent-id ${agentId} --prompt "<请求内容>" --start-at <未来的 ISO 8601 时刻，带 --period 时也可用 now>\`，需要重复执行时加 \`--period <30m | 12h | 7d>\`，请求有自然终点时加 \`--end-at <ISO 8601>\`——不写 \`--agent-id\` 时任务会落到运行本对话的那个 Agent 上，而不是它；也可以直接在该 Agent 的 agent_state/schedule/ 下写 TOML 文件，文件名取有意义的英文名，用 \`start_at\`、\`period\`、\`end_at\` 这几个键。除非用户指定了 Session，否则采用每次新建 Session 的模式。创建后用一行确认你设定的时间安排。`,
    /** The suggestion rows (name / schedule hint / one-line description) and the prompt each prefills — one phrased for this conversation, one for an agent as a whole. */
    suggestionsTitle: "建议",
    suggestions: {
      dailyBrief: {
        name: "每日简报",
        hint: "每个工作日 08:00",
        description: "汇总昨天的进展与今天的待办",
        prompt: "每个工作日早上 8 点给我一份简报：昨天这段对话里的进展与今天的待办",
        agentPrompt: "每个工作日早上 8 点生成一份简报：昨天的进展与今天的待办",
      },
      weeklyReview: {
        name: "每周回顾",
        hint: "每周五 16:00",
        description: "把本周的工作整理成一份状态更新",
        prompt: "每周五 16:00 把本周的工作整理成一份状态更新",
        agentPrompt: "每周五 16:00 把本周的工作整理成一份状态更新",
      },
      followUp: {
        name: "跟进提醒",
        hint: "一次性",
        description: "到点提醒你跟进某件事",
        prompt: "明天 10:00 提醒我跟进 X",
        agentPrompt: "明天 10:00 提醒我跟进 X",
      },
      monitor: {
        name: "监控更新",
        hint: "每 6 小时",
        description: "定期检查一个页面或数据源的变化",
        prompt: "每 6 小时检查 <url> 是否有更新并告诉我变化",
        agentPrompt: "每 6 小时检查 <url> 是否有更新，有变化时告诉我",
      },
    },
    /** Prompt-injection controls (toggle card / template alert / prompt editor), mirroring the memory tab's set. */
    injection: {
      enable: "启用定时任务",
      templateMissing: "提示词模板中没有 {{SCHEDULES}} 占位符，定时任务小节不会进入上下文。",
      insertPlaceholder: "插入 {{SCHEDULES}} 占位符",
      promptSection: "定时任务提示词",
      promptSectionHint:
        "注入模板 {{SCHEDULES}} 占位符的内容，教模型用文件工具管理定时任务；开关关闭或模板无占位符时不注入。",
      promptLabel: "提示词",
      promptPlaceholders: [
        ["{{SCHEDULE_LIST}}", "现有任务名列表（每任务一行「- 名称」；无任务时注入空清单说明）"],
      ] as ReadonlyArray<readonly [string, string]>,
    },
  },

  /** Plugin library page (features/plugins/plugins-page.tsx): one card per library plugin, installed on Agents as a whole. */
  plugins: {
    builtin: "内置",
    builtinHint: "随本次构建自带：安装它不需要下载，但仍需你点安装才会加载。",
    /** An index entry this machine cannot install, and why: the channels it is missing from. */
    cannotInstallHere:
      "此处无法安装：本次构建和本机插件仓里都没有它，索引条目也没有给出可用于校验下载的 integrity。",
    installedRestart: "待重启",
    stateFailed: "加载失败",
    /** A module plugin the running build cannot run at all: it needs a module or interface this build lacks. */
    stateDisabled: "此构建上已停用",
    /** Under a running row: this build has no slot for part of what the plugin contributes. */
    runsPartly: (reason: string) => `此构建上有一部分未生效：${reason}`,
    /** Page notice while this build cannot fully run a listed plugin. */
    unsatisfiedNotice: (n: number) => `当前构建无法完整运行 ${n} 个已装插件，原因见各自的条目。`,
    /** The notice's action: filters the list down to those rows. */
    unsatisfiedShow: "查看",
    /** Page notice while Settings › Plugins narrows the list to the incompatible plugins. */
    incompatibleOnlyNotice: "当前只显示不兼容的插件。",
    /** That notice's action: turns the filter off. */
    incompatibleOnlyShowAll: "显示全部",
    repair: "用 AI 修复",
    repairTitle: (name: string) => `用 AI 修复 ${name}？`,
    repairBody: (name: string) =>
      `将打开一个使用临时 Workspace 的新对话，输入框里已写好修复 ${name} 的提示词；在你发送之前不会执行任何操作。`,
    repairOpen: "打开对话",
    repairNoAgent: "当前 Project 没有可以接手修复的 Agent。",
    /** The repair prompt written into the new chat's composer; the user reads and sends it. */
    repairPrompt: (name: string, disabled: boolean, reason: string) =>
      [
        `这台服务器上装着插件 \`${name}\`，但当前运行的构建${
          disabled ? "无法运行它：它已被停用。" : "无法完整运行它：它的一部分贡献没有生效。"
        }`,
        `平台给出的原因：\n${reason}`,
        "请查明这份构建与插件为什么对不上，然后修复。已安装的插件在服务器数据根目录的 `plugins/node_modules/` 下；随构建自带的插件在构建自己的 `plugins/` 目录下。常见的修法是安装与这份构建匹配的插件版本，或修改插件，使它不再依赖这份构建没有的东西。如果只有更新服务器的构建才能解决，请直接说明，不要改动任何东西。",
        "改动已安装的插件之前，先告诉我你打算改什么。",
      ].join("\n\n"),
    replacesLabel: "替换",
    restartPending: "有已列出但未运行的插件，且本服务器无法免重启应用：重启服务器后加载。",
    uninstall: "移除",
    install: "安装",
    installing: "安装中…",
    /** A channel install's download: the percent while the total is known, a pulse before that. */
    downloading: (percent: number | null) => (percent === null ? "下载中…" : `下载中 ${percent}%`),
    /** The Project-level install: the plugin is listed, and running unless the row says otherwise. */
    deploymentInstalledToast: (name: string) => `已安装 ${name}`,
    /** Listed, but the process could not load it: the reason, not a success. */
    deploymentFailedToast: (name: string, reason: string) => `${name} 加载失败：${reason}`,
    /** A server module's install / removal confirm: what it does, then what it costs, in small type below. */
    applyConfirmInstall: (name: string) => `安装 ${name}`,
    applyConfirmRemove: (name: string) => `移除 ${name}`,
    applyConfirmInstallBody: (name: string) => `将把 ${name} 安装到整个服务端，所有 Project 共用。`,
    applyConfirmRemoveBody: (name: string) =>
      `将从服务端移除 ${name}；仍有其他 Project 使用它时会保留。`,
    applyConfirmWarning: (install: boolean) =>
      `${install ? "安装" : "移除"}会重新装载服务器插件，所有 Project 中正在进行的 Agent 运行都会被中止。`,
    pageTitle: "插件",
    /** The header's machine picker: which machine's plugins the page shows and edits. */
    viewMachine: "机器",
    thisServer: "本机",
    /** A row the Project lists for a machine that has not reported it running yet. */
    notSynced: "尚未同步到该机器",
    /** The tag on a row the shared table lists, and its tooltip (Remove is unavailable on it). */
    sharedTag: "所有机器共用",
    sharedHint: "在 Project 配置中对所有机器统一管理，不能在这里移除。",
    machineUnreadable: (name: string, reason: string) => `无法读取 ${name} 运行的插件：${reason}`,
    /** A machine out of reach, as the header's machine picker lists it. */
    machineOutOfReach: (machine: string) => `${machine}（不可达）`,
    /** A manage-installs row whose machine has not answered yet: its button waits for it. */
    waitingFor: (machine: string) => `等待 ${machine} 答复`,
    /** The header button (admin only) that opens the Settings dialog on its Plugins page. */
    openSettings: "设置",
    pageDesc:
      "所有插件按分类列出。只含技能和／或钩子包的插件随本次构建自带，装到 Agent 上使用；服务端模块插件（如 Agent 运行沙箱后端）由管理员安装到整个服务端。",
    /** The grouping select: its accessible name, and its options, each a phrase that says what it does. */
    groupByLabel: "分组方式",
    groupBy: {
      category: "按类别分组",
      status: "按状态分组",
      kind: "按内容分组",
      none: "不分组",
    },
    /** What a plugin carries: the section titles of the grouping by content. */
    kindLabel: {
      workbenches: "Workbenches",
      skills: "技能",
      hooks: "钩子",
      mcp: "MCP 服务器",
      modules: "服务端模块",
    },
    /** The category of the sandbox backends, and of a plugin whose category the page does not know. */
    sandboxCategory: "Agent 运行沙箱",
    otherCategory: "其他",
    /** A plugin's install status: the word beside the status glyph, and the grouping's section titles. */
    status: {
      update: "可更新",
      installed: "已安装",
      restart: "待重启",
      failed: "加载失败",
      "not-here": "不在本机",
      incompatible: "不兼容",
      available: "可安装",
    },
    /** What a status means for this plugin, on hover over its glyph. */
    statusHint: {
      libraryInstalled: "本 Project 有 Agent 装有它",
      libraryAvailable: "本 Project 还没有 Agent 装它",
      update: (n: number) => `${n} 个 Agent 的已装副本落后于插件库`,
      moduleInstalled: "已安装到服务端并已载入",
      moduleAvailable: "尚未安装到服务端",
      restart: "已安装，重启服务器后载入",
      failed: (reason: string) => `加载失败：${reason}`,
      elsewhere: (machines: string) => `只在 ${machines} 上运行，本机不运行`,
      unsynced: "已安装，尚未同步到该机器",
      /** Appended to a library status counted with Agents on a machine out of reach. */
      lastSeenOn: (n: number) => `（含 ${n} 个在不可达机器上的 Agent，按上次看到）`,
    },
    noMatch: "没有匹配的插件。",
    /** The description of a shipped package the registry has no entry for. */
    shippedNoEntry: "随本次构建自带；市场里还没有它的条目。",
    /** In place of the description of a package that carries none. */
    noDescription: "暂无描述",
    /** The description of an installed package that neither the registry lists nor the build ships. */
    noEntry: "市场里没有它的条目。",
    /** The description while the registry's request has failed: no claim about entries at all. */
    registryUnavailable: "来源不可用。",
    /** The state of a registry entry for other platforms than the machine in view's. */
    otherPlatform: (platforms: string): string => `仅适用于 ${platforms}`,
    /** Why Install is unavailable on such a row. */
    otherPlatformHint: (platforms: string): string =>
      `只能在 ${platforms} 上运行，不适用于本机的平台。要装到那类机器上，请先选中那台机器。`,
    /** The "built in" tag on a library plugin: it ships with the build and needs no download. */
    libraryBuiltinHint: "随本次构建自带；安装到 Agent 即可在那里使用。",
    /** Plugin count in the group header (small text to the right of the category name). */
    pluginCount: (n: number): string => `${n} 个插件`,
    /** Search box of the create dialog's plugin picker. */
    searchPlaceholder: "搜索插件",
    /** Sections of the plugin detail dialog: the description (and the package's README), then the files it installs. */
    detailDescription: "说明",
    detailFiles: "文件",
    detailSkills: "技能",
    detailWorkbenches: "工作台",
    uninstallWorkbenchRecords: "其工作台及保存的记录也会被删除。",
    detailHooks: "钩子",
    /** The detail dialog's section of the MCP servers a plugin installs into an Agent's tools. */
    detailMcpServers: "MCP 服务器",
    /** The detail dialog's links to the package's homepage and repository: their names and hover hints. */
    detailHomepage: "主页",
    detailRepository: "代码仓库",
    /** In place of the README of a package that is not on this server. */
    readmeAfterInstall: "安装后可查看 README",
    /** The tag of a plugin an admin installed on this server (not shipped with the build). */
    installedOnServer: "服务端安装",
    installedOnServerHint: "管理员安装到本服务端的包，不随构建自带。",
    /** The tag of a plugin linked in from a local directory (penguin plugin link). */
    linkedTag: "链接",
    linkedHint: (dir: string) => `链接的本机目录：${dir}。改动目录后下一次装载即生效。`,
    /** The detail line naming the directory a link points at. */
    linkedDirectory: "链接目录",
    /** The detail dialog's export (any member) and delete (admin, a package installed on the server). */
    exportPlugin: "导出",
    exportPluginHint: "下载插件包的 zip，可在另一台服务端的「导入插件」中原样导入",
    deletePlugin: "删除",
    deleteConfirmTitle: (name: string) => `从服务端删除 ${name}`,
    deleteConfirmBody: (name: string) =>
      `将从服务端删除 ${name}，插件库不再列出它；各 Agent 已安装的技能与钩子副本不受影响。`,
    deletedToast: (name: string) => `已从服务端删除 ${name}`,
    /** The import dialog (admin): a tab for each way in — npm, a link, a zip, or an Agent in a chat. */
    importDestination: "服务端插件库",
    importPlugin: "导入插件",
    importServerWide: "插件安装到整个服务端，所有 Project 共用。",
    importTabs: {
      npm: "npm",
      link: "链接",
      zip: "zip",
      agent: "Agent 安装",
    },
    /** The npm tab: a package name, which the server installs from the registry itself. */
    importNpmWhy: "npm 包名，可带版本、范围或标签，由服务端直接从 npm 仓库安装。",
    importNpmLabel: "npm 包名",
    importNpmPlaceholder: "@scope/name 或 name@1.2.0",
    importNpmInvalid: "请输入 npm 包名；链接请用「链接」，其他来源请用「Agent 安装」。",
    /** The link tab: an https link npm fetches, from wherever the server's network reaches. */
    importLinkWhy:
      "指向 git 仓库或 tarball 的 https 链接，由服务端直接获取并安装；服务端会访问你给出的任意 https 地址，包括内网地址。",
    importLinkLabel: "链接",
    importLinkPlaceholder: "https://github.com/… 或 github:owner/repo",
    importLinkInvalid: "请输入仓库或 tarball 链接；包名请用「npm」，其他来源请用「Agent 安装」。",
    /** A folder or a file inside a repository on the link tab, and the action that hands it to the agent tab. */
    importLinkSubpath: "仓库内的文件夹或文件请用「Agent 安装」。",
    importLinkAskAgent: "改为让 Agent 安装",
    importCost: "含服务端模块的插件会重新装载服务器插件，中止所有 Project 中正在运行的 Agent。",
    /** On the npm, link and zip tabs: what installing runs, said plainly. */
    importScriptsRun: "安装脚本将在服务器上运行，请确认来源可信。",
    importAgentWhy:
      "Agent 审阅来源，必要时转换格式，再用 penguin plugin install 安装。支持 Codex 和 Claude Code 插件。",
    importSourceLabel: "插件来源",
    importSourcePlaceholder: "链接、本地路径或描述",
    importSourceToken: "<插件来源>",
    /** The prompt's first sentence, by what kind of source was pasted (plugin-import-prompt.ts). */
    importPromptLead: {
      link: (source: string) => `把 ${source} 处的 PenguinHarness 插件安装到本服务端。`,
      localPath: (source: string) =>
        `把本地文件夹 ${source} 中的 PenguinHarness 插件安装到本服务端。`,
      reference: (source: string) =>
        `找到下面描述的 PenguinHarness 插件并安装到本服务端：${source}`,
    },
    importPromptTail: (projectId: string) =>
      `PenguinHarness 插件是一个 npm 包：package.json（npm 字段：name、version、description），\`src/index.ts\`（其装饰器声明插件携带的一切：卡片、\`skills/<name>/SKILL.md\`、MCP 服务器），以及构建时据此写出的 \`ifaces.json\`——服务端读取的正是它。无论来源是什么，安装前先读完它的 package.json、src/index.ts 和随附的全部脚本，说明它做什么、会运行什么；有任何可疑之处就停下来告诉我。来源本身已是这样的包时——在 npm 上、在指向 git 仓库或 tarball 的 https 链接处，或在本地文件夹中（先构建：\`npm install && npm run build\`）——用 \`penguin plugin install <npm 包名、https 链接或文件夹> --project-id ${projectId}\` 安装。来源是其他形态时——GitHub 仓库中的文件夹或文件、Codex（\`.codex-plugin\`）或 Claude Code（\`.claude-plugin\`）插件、Skill 仓库——先读 \`plugin-porting\` Skill 并照做：在固定的 commit 上获取来源，在临时文件夹中构建插件包并审阅，再以同样的方式安装该文件夹。插件的 MCP 服务器（\`.mcp.json\` 或 \`mcpServers\` 映射）是插件的一部分：把它们转成模块的 \`mcpServers\` 条目带入，包内绝不写入任何密钥值。最后报告装上的包名和版本、包含的 Skill 与 MCP 服务器、我需要为这些服务器在密钥保险柜中设置的键，以及你舍弃了哪些内容。`,
    importUploadDesc: "package.json 位于 zip 根目录或唯一顶层目录，不含 node_modules。",
    importUploadAction: "选择 zip 文件",
    importExamples: [
      {
        key: "browser-automation",
        label: "浏览器自动化",
        description: "浏览网页、填写表单",
      },
      {
        key: "data-analysis",
        label: "数据分析",
        description: "分析数据、制作图表",
      },
      {
        key: "humanizer",
        label: "Humanizer",
        description: "去除文字中的 AI 腔",
      },
      {
        key: "use-bento-slides",
        label: "Bento Slides",
        description: "制作演示文稿",
      },
    ],
    importedToast: (name: string, version: string | null) =>
      version === null ? `已安装 ${name}` : `已安装 ${name} ${version}`,
    importUnchangedToast: (name: string, version: string | null) =>
      `服务端已安装 ${name}${version === null ? "" : ` ${version}`}，无需更新`,
    /** The confirm when the zip holds another version of a package on this server (409 plugin_exists). */
    replaceTitle: "替换已安装的插件",
    replaceBody: (name: string, installed: string, incoming: string) =>
      `服务端已安装 ${name} ${installed}，zip 中是 ${incoming}。替换后，所有 Project 改用 zip 中的版本。`,
    replaceAction: "替换",
    /** Usage count in the card metadata (shows "unused" instead of a bare 0). */
    usedByAgents: (n: number): string => (n === 0 ? "未被使用" : `${n} 个 Agent 在用`),
    /** Quick start's tooltip: what pressing it does, and what it does not. */
    quickStartHint: "快速开始：打开一份带该插件演示的草稿——点发送之前什么都不会运行",
    quickStartInstallTitle: (plugin: string, agent: string) =>
      `先把 ${plugin} 安装到 ${agent} 再快速开始？`,
    quickStartAfterInstall: "随后打开一份带演示的草稿；点发送之前什么都不会运行。",
    quickStartNotRunning: "插件运行后才能快速开始——它正在等待重启，或加载失败",
    quickStartNeedsAdmin: "模块插件由管理员安装；运行后才能快速开始",
    /** The demo of a module plugin that declares none. */
    quickStartGenericText: (specifier: string) =>
      `演示一下 ${specifier} 插件能做什么：在当前工作区里拿个小东西用一用，并告诉我它带来了什么变化。`,
    /** Top toast shown on successful install / uninstall. */
    installedToast: (plugin: string, agent: string): string => `已将 ${plugin} 安装到 ${agent}`,
    uninstalledToast: (plugin: string, agent: string): string => `已从 ${agent} 卸载 ${plugin}`,
    /** The manage-installs dialog's first row: a new Agent for this plugin, made through the Create agent dialog. */
    blankAgent: "新建空白 Agent",
    blankAgentCreate: "新建并安装",
    /** The row button's hint: it opens a dialog rather than creating at once. */
    blankAgentHint: "打开「创建 Agent」对话框，已勾选此插件",
    /** Names the new Agent alone: its default name is the plugin's title, which the list's title already shows. */
    blankAgentCreatedToast: (agent: string): string => `已新建 ${agent}，并装上此插件`,
    updateOutdated: (n: number): string => `有新版本：更新 ${n} 个 Agent 的安装`,
    updateConfirmTitle: (name: string): string => `更新 ${name}`,
    updateConfirmWarning: (name: string): string =>
      `更新 ${name} 会把库内当前副本重装到各 Agent，覆盖其已安装的技能与钩子文件——本地改动会丢失，如有需要请先导出备份。`,
    updatedToast: (plugin: string, n: number): string =>
      `已将 ${plugin} 更新到最新版（${n} 个 Agent）`,
    /** Uninstall confirmation: removing the installed copy deletes its files (local edits included). */
    uninstallConfirmTitle: (name: string): string => `卸载 ${name}`,
    uninstallConfirmBody: (plugin: string, agent: string, withMcp: boolean): string =>
      `确定从 ${agent} 卸载 ${plugin} 吗？其已安装的技能与钩子文件（含本地改动）${withMcp ? "以及它的 MCP 服务器" : ""}将被删除。`,
    /** An MCP server's marks (the detail dialog, Manage installs): icons whose hover sentence says what stands between the server and its tools. */
    mcpNeedsSetup: (keys: string[]): string => `待设置：${keys.join("、")}`,
    /** Appended to the needs-setup sentence: where the values go, and who may write them. */
    mcpSetUpWhere: "在「密钥保险柜」中填写",
    mcpSetUpByOwner: "由 Project owner 填写",
    mcpSignIn: "需要 OAuth 登录——当前版本尚不支持",
    mcpRunsCommand: (command: string): string => `Agent 会话开始时在本服务器上运行 ${command}`,
    /** The confirm before installing a plugin with a stdio server (any member): the command the server will run. */
    installStdioTitle: (plugin: string, agent: string): string => `将 ${plugin} 安装到 ${agent}？`,
    /** `machine`: the machine the Agent lives on, where the command runs; omitted, this server. */
    installStdioBody: (server: string, command: string, machine?: string): string =>
      `它的 MCP 服务器 ${server} 会在该 Agent 每次开始会话时，在${machine === undefined ? "本服务器" : ` ${machine} `}上运行 ${command}。`,
    /** The Set up form (Project owner): the vault values a plugin's MCP servers wait for. */
    setUp: "设置",
    setUpTitle: (plugin: string, agent: string): string => `为 ${agent} 设置 ${plugin}`,
    setUpDesc: "填写的值存入该 Agent 的密钥保险柜，MCP 服务器连接时读取。",
    /** A key the vault already holds: the server receives that value, so it is named, not asked for. */
    setUpKeySet: "已设置",
    setUpKeySetHint: "密钥保险柜中已有这个值，MCP 服务器会收到它",
    setUpHelpLink: "去哪里获取",
    /** An update's parts: an MCP server entry is rewritten whole (it carries no version). */
    updatePartMcp: "MCP 服务器",
    updatePartReplaced: "替换",
    /** The import dialog: what a plugin's MCP server is, said once under every tab. */
    importMcpNote:
      "插件可能带有 MCP 服务器：stdio 服务器是 Agent 会话开始时在本服务器上运行的命令，远程服务器是本服务器会去连接的地址。",
  },

  /** The Agent settings "Plugins" tab (features/agents/plugins-tab.tsx): the Agent's plugins and the parts each brought, the Agent's own parts last. */
  agentPlugins: {
    /** The Plugins tab's sub-page switch: its accessible name, and each sub-page's label. */
    subNav: "插件的子页面",
    subPages: {
      plugins: "插件",
      skills: "技能",
      hooks: "钩子",
      workbenches: "工作台",
    },
    /** Each sub-page's fold: what it holds and what its actions do. */
    desc: {
      plugins:
        "这个 Agent 装了哪些插件，以及插件库里还能给它装哪些。安装会把插件的技能、钩子包、MCP 服务器和工作台写进这个 Agent，卸载会一次删掉它们。",
      skills:
        "这个 Agent 的全部技能，插件装进来的和你自己创建或导入的都在这里。元数据进入系统提示词，正文由模型按需读取。卸载会删除整个技能目录。",
      hooks:
        "这个 Agent 的全部钩子包：harness 在循环的钩子点运行的脚本，例如每个 Task 结束后。卸载会删除整个钩子包目录。",
      workbenches:
        "这个 Agent 的全部工作台。可以打开、重新加载、查看历史版本、导出或移除，也可以只关掉它而保留数据。「展示到应用中心」把工作台作为应用放到应用中心页面。",
    },
    /** The fold's second paragraph for a member: what only the owner can do on that sub-page. */
    readOnly: {
      plugins: "卸载插件只有 Project 所有者可以操作。",
      skills: "「启用技能」和技能提示词只有 Project 所有者可以修改。",
      hooks: "「启用钩子」只有 Project 所有者可以修改。",
      workbenches: "「启用工作台」和每个工作台的开关只有 Project 所有者可以修改。",
    },
    openMarket: "打开插件市场",
    /** The Plugins sub-page's two sections. */
    installedSection: "已安装",
    availableSection: "可安装",
    installedEmpty: "这个 Agent 还没有装插件。",
    libraryEmpty: "插件库里还没有可以装到 Agent 上的插件。",
    /** A plugin's status on this Agent, and what it means on hover. */
    status: {
      installed: "已安装",
      update: "可更新",
      incomplete: "不完整",
      "not-in-library": "不在插件库",
      available: "可安装",
    },
    statusHint: {
      installed: "这个插件的部件都在。",
      update: "插件库里有更新的版本。点「更新」换成新版本。",
      incomplete: "这个插件少了一些部件。点「更新」把它们装回来。",
      "not-in-library": "管理员已把这个插件从插件库中删除，所以无法更新。",
      available: "这个 Agent 还没有装这个插件。",
    },
    /** The parts the uninstall confirmation lists, one per line. */
    partSkill: (name: string) => `技能：${name}`,
    partHook: (name: string) => `钩子包：${name}`,
    partMcp: (name: string) => `MCP 服务器：${name}`,
    partWorkbench: (name: string) => `工作台：${name}`,
    uninstallBody: (plugin: string, agent: string) =>
      `将从 ${agent} 删除 ${plugin} 的以下部件，本地改动也会一起删除：`,
    uninstallWorkbenchData:
      "工作台的数据和历史版本会一起删除。只想暂时不用的话，关掉它的开关即可。",
    /** A part the server could not remove, and why; the rest were removed. */
    failedPart: (name: string, error: string) => `${name}（${error}）`,
    uninstallPartly: (plugin: string, failed: string) =>
      `${plugin} 已卸载，但这些部件没能删除：${failed}`,
    updatedToast: (plugin: string, agent: string) => `已在 ${agent} 上更新 ${plugin}`,
    /** A plugin's detail: what of it is on this Agent, by kind, and where each kind is managed. */
    onAgentTitle: "在这个 Agent 上",
    partKinds: {
      skills: "技能",
      hooks: "钩子包",
      mcpServers: "MCP 服务器",
      workbenches: "工作台",
    },
    managePart: {
      skills: "去「技能」管理",
      hooks: "去「钩子」管理",
      workbenches: "去「工作台」管理",
      mcpServers: "去「工具」编辑",
    },
    /** A part the library ships and the Agent lacks. */
    missingPart: "缺失",
    missingPartHint: "插件库里的这个部件不在这个 Agent 上。点「更新」把它装回来。",
    /** The removal of a part a plugin installed: where it can be put back. */
    partFromPluginNote: (plugin: string) =>
      `它由插件 ${plugin} 安装，之后可以在「插件」里点「更新」装回。`,
    /** The puzzle mark after a part's name: its accessible name and tooltip, saying what a press does. */
    partSource: (plugin: string) => `由插件 ${plugin} 安装，点击在「插件」子页面中定位`,
    /** Each kind sub-page's list with no row. */
    skillsEmpty: "这个 Agent 还没有技能。",
    hooksEmpty: "这个 Agent 还没有钩子包。",
    workbenchesEmpty: "这个 Agent 还没有工作台。",
  },

  /** An Agent's hook packages on its Plugins tab's Hooks sub-page (features/agents/agent-hooks.tsx): the rows, the enable switch, the import modal (chat import / zip upload) and the export. The hook-point chips carry the bare point name (`stop`, `user_prompt`) and need no string. */
  hooks: {
    /** The agents page's hook-count stat (hover title / accessible name). */
    hookCount: (n: number): string => `${n} 个钩子包`,
    exportHook: "打包导出",
    importHook: "导入钩子",
    importChatTitle: "推荐：让 Agent 在对话中导入",
    importChatWhy:
      "Agent 会通读来源、逐个审查脚本，再把钩子包安装到该 Agent 上，比直接上传更可靠。",
    importSourceLabel: "钩子来源",
    importSourceHint:
      "支持 URL / GitHub 仓库 / 本地路径 / 一段描述，或其他工具的钩子配置（如 Claude Code settings.json 的 hooks 块）",
    importSourcePlaceholder: "https://…、/path/to/hooks，或「写一个 stop 钩子：每次任务结束后…」",
    /** Preview placeholder shown in the generated prompt before a source is entered. */
    importSourceToken: "<来源>",
    importPromptLabel: "发送给 Agent 的 Prompt（预览）",
    /** Lead sentence for a URL / repo / path source; free text (a description, a pasted hooks config) is used verbatim as the lead instead. Composed with importPromptTail by buildHookImportPrompt (features/agents/hook-import.ts). */
    importPromptLead: (s: string): string => `把 ${s} 导入为钩子包。`,
    importCopyPrompt: "复制 Prompt",
    importOpenChat: "打开新对话",
    importUploadTitle: "上传钩子包 zip",
    importUploadDesc:
      "zip 根目录为 hooks.json 与脚本，或仅含一个内含它们的顶层目录。导入即生效：只要该 Agent 启用了钩子，其脚本就会在本机的钩子点运行，请只导入可信的包。",
    importUploadAction: "选择 zip 文件",
    importUploading: "上传中…",
    importDoneToast: "钩子包已安装",
    importOverwriteTitle: "覆盖已安装钩子包",
    importOverwriteBody: (name: string): string =>
      `钩子包「${name}」已存在，覆盖安装将替换其全部文件（含本地改动），不可恢复。确认继续？`,
    importOverwriteAction: "覆盖安装",
    /** The fixed tail joined after the lead (features/agents/hook-import.ts): the review step, the package format, the script contract and the install target, named by Project and Agent id. */
    importPromptTail: (projectId: string, agentId: string): string =>
      [
        "先完整阅读来源，逐个审查脚本有没有恶意行为（外传数据、改动来源之外的文件、执行来路不明的命令等），确认安全后再继续。",
        '然后产出一个 PenguinHarness 钩子包：一份 hooks.json（name、description、description_zh、version（格式 YYYY.MM.DD.N），以及各钩子点的命令列表 stop / pre_tool_use / user_prompt，每项为 { "command": "<脚本相对路径>", "timeout": <秒> }）加上纯 Node 的 .mjs 脚本（只用内置模块）。用不到的钩子点可以省略或写成 []；user_prompt 的条目可以另加 "trigger": "prompt"（缺省：用户每次提交 Prompt 时运行）或 "host"（只在宿主按包名启动该包的流程时运行）。',
        '脚本契约：stdin 收到一份 JSON——stop 点为 { "hook": "stop", "session_id", "trace_path" }（trace_path 是 Session 正在写入的 Trace 文件，无 Trace 时缺省），pre_tool_use 点另有 tool_name、tool_call_id、arguments（原始参数 JSON 串），user_prompt 点带 trace_path、scratchpad_dir 与 prompt（用户的消息文本）；stdout 为空即无意见，否则一份 JSON 回答——stop 点 { "decision": "continue" | "stop", "input", "reason", "output", "subagent"? }，pre_tool_use 点 { "decision": "allow" | "deny", "reason", "output" }，user_prompt 点 { "context" }，它在每条 Prompt 中紧随用户消息发出；退出码非零、stdout 不是 JSON 或超时都按失败记录、不采纳。',
        `把它安装到 Project「${projectId}」中 Agent「${agentId}」的 agent_state/hooks/<name>/ 目录（目录名即包名，须匹配 ^[A-Za-z0-9_-]+$），最后向我说明它做什么、在哪个钩子点触发。`,
      ].join("\n"),
    uninstallConfirmTitle: (name: string): string => `卸载 ${name}`,
    uninstallConfirmBody: (name: string, agent: string): string =>
      `确定从 ${agent} 卸载钩子包 ${name} 吗？其全部脚本（含本地改动）将被删除。`,
    uninstalledToast: (name: string, agent: string): string => `已从 ${agent} 卸载钩子包 ${name}`,
    /** The Agent-level switch card at the top of the tab (usePromptInjection); hooks have no prompt half. */
    injection: {
      enable: "启用钩子",
      enableHint:
        "开启后，该 Agent 新建的 Session 会在钩子点运行全部已安装的钩子包；关闭后新建的 Session 不运行任何钩子，已安装的包仍保留在磁盘上。进行中的 Task 保持开始时的设置，直到其上下文被压缩。",
      savedToast: "已保存，自下一轮对话起生效",
    },
  },

  pluginRegistry: {
    empty: "暂无插件",
    /** Card metadata: the entry's package specifier doubles as the install string. */
    specifierHint: "包名，即 Project 插件列表里写的那串",
    /** Shown above the list when a source answered with nothing, so a short list is not read as a complete one. */
    sourceUnavailable: (count: number): string =>
      count === 1
        ? "有 1 个插件来源无法访问，下面的列表可能不完整。"
        : `有 ${count} 个插件来源无法访问，下面的列表可能不完整。`,
    /** Shown while the server is still reading a source: the list holds what has answered so far. */
    sourcePending: (count: number): string =>
      count === 1
        ? "有 1 个插件来源仍在加载，加载完成后其中的插件会出现在这里。"
        : `有 ${count} 个插件来源仍在加载，加载完成后其中的插件会出现在这里。`,
    /** Shown while searching as sources are still loading: the empty result is not yet final. */
    searchWhileDownloading: "插件索引仍在下载，搜索结果暂时不含未加载来源的插件，稍等片刻再试。",
    copySpecifier: "复制包名",
    installHint: "在插件市场页安装：该行的「安装」按钮会为当前 Project 要求它。",
    /** The contents listed under one name: the list shows only the one an install takes. */
    contents: "全部内容",
    contentsHint: "这个名字下列出的每一份内容。插件市场只显示一行，即安装会取的那一份。",
    contentVersion: "版本",
    contentIntegrity: "integrity（前 16 位）",
    contentStored: "在本机仓",
    contentLinked: "当前这一代链接",
    contentNoIntegrity: "无",
    yes: "是",
  },

  skills: {
    quickInvoke: "快速开始",
    /** Pre-filled body for quick invoke (per UI language; English is `use the <name> skill`). */
    quickInvokeText: (name: string): string => `使用 ${name} 技能`,
    /** Bulk controls of the multi-select skill panel; both act on the rows the search box currently leaves visible. */
    selectAll: "全选",
    selectNone: "全不选",
    selectedCount: (n: number): string => `已选 ${n} 个`,
    manageInstall: "管理安装",
    manageInstallTitle: (name: string): string => `管理安装：${name}`,
    install: "安装",
    installed: "已安装",
    uninstall: "卸载",
    /** Skill count in the group header (small text to the right of the group name). */
    skillCount: (n: number): string => `${n} 个技能`,
    /** The plugin library's per-Agent update button, and the confirm buttons of every update dialog. */
    updateAction: "更新",
    /** Toast after uninstalling one skill from an Agent. */
    uninstalledToast: (skill: string, agent: string): string => `已从 ${agent} 卸载 ${skill}`,
    /** Uninstall confirmation: removing the installed copy deletes its files (local edits included). */
    uninstallConfirmTitle: (name: string): string => `卸载 ${name}`,
    uninstallConfirmBody: (skill: string, agent: string): string =>
      `确定从 ${agent} 卸载 ${skill} 吗？已安装的技能文件（含本地改动）将被删除。`,
    /** An Agent's Skills on its Plugins tab's Skills sub-page (rows + import modal). */
    exportSkill: "打包导出",
    importSkill: "导入技能",
    importChatTitle: "推荐：让 Agent 在对话中安装",
    importChatWhy: "Agent 能完整阅读、审查并按需调整技能内容，比直接上传更可靠。",
    importSourceLabel: "技能来源",
    importSourceHint: "支持网页 / GitHub 仓库或目录 / 本地路径 / 其他生态的安装命令",
    importSourcePlaceholder: "https://…、git 仓库、/path/to/skill 或 npx skills add <name>",
    /** Preview placeholder shown in the generated prompt before a source is entered. */
    importSourceToken: "<来源>",
    importPromptLabel: "发送给 Agent 的 Prompt（预览）",
    /** Per-source lead sentence of the generated install prompt; composed with importPromptTail by buildImportPrompt (features/agents/skill-import-source.ts). */
    importPromptLead: {
      webUrl: (s: string): string => `请阅读这个网页，并把其中的 Skill 安装到你的技能目录：${s}。`,
      repoUrl: (s: string): string =>
        `请获取这个仓库或目录（git clone 或直接抓取），定位其中含 SKILL.md 的技能目录，并安装到你的技能目录：${s}。`,
      localPath: (s: string): string =>
        `请直接读取这个本地路径下的技能文件，并安装到你的技能目录：${s}。`,
      command: (s: string): string =>
        `这是一条其他生态的技能/插件安装命令，请不要直接执行：先解读它会安装什么，从对应的仓库或注册表获取相同内容，再安装到你的技能目录：${s}。`,
      reference: (s: string): string =>
        `请根据这个技能/插件引用找到其来源（仓库、插件市场或文档页），并把对应的 Skill 安装到你的技能目录：${s}。`,
    },
    /** Shared security tail appended to every prompt variant (skill-porting reads fine even when that skill is absent). */
    importPromptTail:
      "安装前请完整阅读全部内容，确认安全、无恶意指令后再写入，并向我说明它的用途。如果你安装了 skill-porting 技能，请先阅读并按其流程处理。",
    importCopyPrompt: "复制 Prompt",
    importOpenChat: "打开新对话",
    importUploadTitle: "上传技能 zip 包",
    importUploadDesc: "zip 根目录为 SKILL.md，或仅含一个内含 SKILL.md 的顶层目录。",
    importUploadAction: "选择 zip 文件",
    importUploading: "上传中…",
    importDoneToast: "技能已安装",
    importOverwriteTitle: "覆盖已安装技能",
    importOverwriteBody: (name: string): string =>
      `技能「${name}」已存在，覆盖安装将替换其全部文件（含本地改动），不可恢复。确认继续？`,
    importOverwriteAction: "覆盖安装",
    /** Prompt-injection controls (toggle card / template alert / prompt editor), mirroring the memory tab's set. */
    injection: {
      enable: "启用技能",
      templateMissing: "提示词模板中没有 {{SKILLS}} 占位符，技能小节不会进入上下文。",
      legacyTemplate:
        "模板仍是旧版硬编码的 # Skills 段落：一键迁移会将该段落原位替换为 {{SKILLS}} 占位符，措辞不变，此后可在下方编辑。",
      insertPlaceholder: "插入 {{SKILLS}} 占位符",
      migrate: "迁移为 {{SKILLS}} 占位符",
      promptSection: "技能提示词",
      promptSectionHint: "注入模板 {{SKILLS}} 占位符的内容；开关关闭或模板无占位符时不注入。",
      promptLabel: "提示词",
      promptPlaceholders: [
        ["{{SKILL_METADATA}}", "已安装技能的元数据行（每技能一行「- 名称 — 描述」；无技能时为空）"],
      ] as ReadonlyArray<readonly [string, string]>,
    },
  },

  chat: {
    workspacePanel: "文件浏览",
    memoryViewTitle: "记忆",
    openAgents: "智能体面板",
    newSessionMenu: "新建对话",
    chooseAgent: "选择 Agent",
    chooseModel: "选择模型",
    thinkingLevel: "思考等级",
    /** Tier names for every surface that DISPLAYS an already-chosen level — the composer picker's trigger and tooltip, the mid-chat switch dialog and its toasts, the Project chat-defaults control and its read-only row. Chinese only, no wire value (per maintainer request): once the tier is picked, the English spelling is noise on a control this narrow, and it reads badly inside the 「…」 of the switch prose. `none` exists purely to display a stored legacy value — it is never offered as a choice (many models cannot disable thinking). */
    thinkingLevelNames: {
      none: "无",
      low: "低",
      medium: "中",
      high: "高",
      xhigh: "极高",
      max: "最高",
    } satisfies Record<ThinkingLevelName, string> as Readonly<Record<string, string>>,
    /** Dropdown-row variant of the name above: choosing is where the wire value earns its place, so a menu row annotates the Chinese name with the value the pick will send. Only the composer's own dropdown uses it — a native `<select>` renders the picked option's text on the collapsed control too, which would put the annotation straight back onto a trigger. */
    thinkingLevelMenuName: (name: string, level: string): string => `${name} (${level})`,
    /** Mid-chat switch guard (issue #310): confirm before a level change that costs prompt-cache hits over the existing history. Title is the dialog's accessible name only. */
    thinkingSwitchTitle: "切换思考等级",
    thinkingSwitchBody: (to: string): string =>
      `将思考等级切换为「${to}」？会话中途切换会降低提示词缓存命中率、增加成本，先压缩上下文再切换更省。`,
    /** Shown under the body when the session isn't idle — compaction can only start on an idle session. */
    thinkingSwitchBusyHint: "会话正在运行，压缩要等空闲后才能开始。",
    /** Primary (recommended) choice: compact first, then apply the switch. */
    thinkingSwitchCompactFirst: "压缩后切换",
    thinkingSwitchConfirm: "仍要切换",
    /** Toast when the compaction starts: the switch is applied once it ends. */
    thinkingSwitchCompacting: "正在压缩上下文，压缩结束后切换思考等级。",
    thinkingSwitchApplied: (to: string): string => `上下文已压缩，思考等级已切换为「${to}」。`,
    /** Compaction ended without completing — the switch still applies, so say both. */
    thinkingSwitchCompactFailed: "压缩未成功完成，思考等级已照常切换。",
    /** In-conversation model switch (the session toolbar's model picker). Title is the confirm dialog's accessible name only. Unlike the thinking level there is no "switch anyway": a switch compacts on the current model first while that model is available; a failed compaction, or a current model that is unavailable, hands the history over by Trace path instead. */
    modelSwitchInSessionTitle: "切换模型",
    modelSwitchInSessionConfirm: "压缩并切换",
    /** Confirm label when the transcript is empty: nothing to compact, so it only switches. */
    modelSwitchInSessionDirectConfirm: "切换",
    modelSwitchInSessionBody: (from: string, to: string): string =>
      `将先用当前模型「${from}」压缩上下文，成功后以「${to}」继续本对话；压缩失败则改为把本对话的 Trace 文件路径交给「${to}」。`,
    /** Body when the current model is unavailable (not configured, or no key): nothing is summarized, and the target gets the Trace path. */
    modelSwitchInSessionHandoverBody: (from: string, to: string): string =>
      `「${from}」当前不可用，不做摘要：将把本对话的 Trace 文件路径交给「${to}」，由它按需读取此前的历史。`,
    /** Body when the transcript is empty: there is no context to compact, so the switch is immediate. */
    modelSwitchInSessionDirectBody: (to: string): string =>
      `当前上下文没有内容，将直接切换到「${to}」。`,
    /** Body when the transcript ends in a completed compaction or a model switch with nothing since: the switch runs no compaction and continues from what that context opened with (a summary, or nothing). */
    modelSwitchInSessionCompactedBody: (to: string): string =>
      `上下文刚压缩或切换过、此后没有新的对话，不会再次压缩：本对话将直接以「${to}」继续。`,
    /** Toast once the server accepted a compacting switch: the row in the conversation carries it from here. */
    modelSwitchInSessionStarted: (from: string, to: string): string =>
      `正在用「${from}」压缩上下文，完成后切换到「${to}」。`,
    /** Toast once the server accepted a switch that compacts nothing (the context was just compacted or switched): the model-change marker in the conversation carries it from here. */
    modelSwitchInSessionSwitching: (to: string): string => `正在切换到「${to}」。`,
    /** Toast when the switch completed inside the request (the Session had never run). */
    modelSwitchInSessionApplied: (to: string): string => `已切换到「${to}」。`,
    workspaceHere: "本机",
    /** Why a listed machine cannot be picked — shown ON its row, where the question is asked. */
    workspaceMachineWhy: {
      "no-identity": "待识别",
    },
    workspaceAuto: "临时工作区",
    /** The finder's no-folder button; `workspaceTempRule` is its tooltip while the folder it would get is unknown. */
    workspaceClear: "从临时工作区开始",
    workspaceTempRule: "在 Agent 目录的 workspaces/ 下新建一个空目录",
    workspaceDirInvalid: "目录不存在或无法访问，已回退",
    /** The Workspace finder: the modal the Workspace pickers open (workspace-finder.tsx). */
    finder: {
      choose: "选择",
      back: "后退",
      forward: "前进",
      /** Toolbar: the parent folder. */
      up: "上一级",
      refresh: "刷新",
      /** The address bar turned into a text field: its accessible name and placeholder. */
      address: "路径",
      addressPlaceholder: "输入绝对路径，或以 ~ 开头",
      /** What clicking the address bar does (also ⌘⇧G / Ctrl+Shift+G). */
      editPath: "编辑路径",
      filter: "筛选",
      showSidebar: "显示侧边栏",
      hideSidebar: "隐藏侧边栏",
      quickAccess: "常用",
      /** Windows only: the section listing the drives. */
      thisPc: "此电脑",
      /** The same section on a Mac (its volumes) or a Linux machine (the root and the mounted devices). */
      locations: "位置",
      /** A Windows drive with no label of its own, by its type, as Explorer names it; the letter follows. */
      drives: {
        drive: "本地磁盘",
        removable: "U 盘",
        network: "网络驱动器",
        optical: "CD 驱动器",
      },
      /** A Linux machine's root directory, as its file managers name it. */
      fileSystem: "文件系统",
      /** The caret before the path that lists the machine's drives or volumes: its accessible name and hint. */
      switchLocation: "切换位置",
      recent: "最近使用",
      machines: "机器",
      places: {
        desktop: "桌面",
        documents: "文档",
        downloads: "下载",
        pictures: "图片",
      },
      /** Finder's own name for Documents, used when the browsed machine is a Mac. */
      documentsMac: "文稿",
      addToQuickAccess: "添加到常用",
      removeFromQuickAccess: "从常用中移除",
      /** The + beside the Quick access heading. */
      addCurrentToQuickAccess: "将当前文件夹添加到常用",
      /** Accessible name of a Quick access row's remove button. */
      removeNamed: (name: string): string => `从常用中移除「${name}」`,
      open: "打开",
      /** Accessible name of the enter button at the end of a folder row. */
      openFolder: (name: string): string => `打开「${name}」`,
      chooseThis: "选择此文件夹",
      chooseCurrent: "选择当前文件夹",
      copyPath: "复制路径",
      /** Accessible name of the breadcrumb trail. */
      path: "当前路径",
      columnName: "名称",
      columnModified: "修改日期",
      /** Tooltip on a file row: files are listed for context but cannot be picked. */
      fileNotSelectable: "只能选择文件夹",
      /** The new-folder row's field: what an empty field asks for. */
      newFolderPlaceholder: "输入名称，按 Enter 新建",
      /** Accessible name of the × that closes the new-folder row. */
      newFolderCancel: "取消新建文件夹",
      /** Under the new-folder field: a character this machine does not allow in a name. */
      newFolderInvalid: (chars: string): string => `名称不能包含 ${chars}`,
      newFolderHidden: "以「.」开头的是隐藏文件夹，这里不会列出，请换个名称",
      newFolderExists: (name: string): string => `这里已有名为「${name}」的项目`,
      /** Windows drops a trailing dot or space, so the folder made would not be the one named. */
      newFolderTrailing: "名称不能以空格或「.」结尾",
      newFolderReserved: (name: string): string => `「${name}」是 Windows 保留的名称`,
      /** Made, but the listing read back does not show it under that name. */
      newFolderNotListed: (name: string): string => `已新建「${name}」，但这里的列表里找不到它`,
      empty: "此文件夹为空",
      noMatch: (q: string): string => `没有名称包含「${q}」的项目`,
      deniedTitle: "无法读取此文件夹",
      denied: "运行服务的账户没有读取此文件夹的权限。",
      /**
       * macOS privacy protection refused the folder and this page cannot ask for it (a browser
       * tab, or another machine's listing): the process that reads it has to be allowed.
       */
      deniedMacServer:
        "macOS 阻止了对此文件夹的访问。运行服务的进程需要被放行：从终端启动的服务归该终端所有，请在「系统设置 → 隐私与安全性 → 文件与文件夹」里放行该终端（或给它完全磁盘访问权限）后重试。",
      /** The desktop app can ask: before it has (see allowAccess). */
      deniedMacAsk:
        "macOS 阻止了对此文件夹的访问。点「允许访问」向 macOS 申请，macOS 询问时选择允许。",
      /** Asked, and the folder is still refused: a packaged app. */
      deniedMacRefused:
        "系统没有放行。若「文件与文件夹」里没有 PenguinHarness，请在「完全磁盘访问权限」里用 + 添加它，然后再试。",
      /** Asked, and the folder is still refused: a development instance, whose reads macOS charges to its terminal. */
      deniedMacRefusedDev:
        "这是未打包的开发实例：macOS 把它的文件访问算在启动它的终端名下。请在「文件与文件夹」里放行该终端（或给它完全磁盘访问权限），再试。",
      /** Has the desktop app read the folder in its own name, which is what makes macOS ask. */
      allowAccess: "允许访问",
      /** The same button while the app's read waits for the user to answer macOS. */
      allowAccessWaiting: "等待 macOS 询问…",
      /** Opens System Settings at the Privacy & Security pane the box names. */
      openSystemSettings: "打开系统设置",
      loadFailed: "无法打开此文件夹",
    },
    /** Grouping toggle of the sidebar conversation list (workspace grouping is the default) and the workspace groups. */
    groupByWorkspace: "按工作区分组",
    groupByAgent: "按智能体分组",
    groupByTime: "按时间分组",
    /** Time-mode bucket names (last day / last month / older), by last activity. */
    timeGroups: {
      day: "近一天",
      month: "近一月",
      earlier: "更早",
    },
    /** Session-list section header controls: search / list settings / mode-dependent create (具体新建的对象按分组方式决定). */
    searchSessions: "搜索会话",
    searchSessionsPlaceholder: "搜索会话…",
    searchClear: "清除搜索",
    /** Zero hits: the filter only sees already-loaded conversations, so the copy says so rather than claiming none exist. */
    searchNoMatches: "已加载的会话中无匹配",
    listSettings: "列表选项",
    groupModeSection: "分组方式",
    sortModeSection: "排序方式",
    sortManual: "手动排序",
    sortRecent: "最近更新",
    newWorkspaceEntity: "新建工作区",
    /** A Workspace group's overflow (… right of the header "+"): every single-directory group can browse its files, be renamed, and be deleted (its active conversations archived). */
    workspaceMenu: "工作区选项",
    renameWorkspace: "重命名工作区",
    renameWorkspaceLabel: "名称",
    renameWorkspaceHint: "留空则使用目录名",
    deleteWorkspace: "删除工作区",
    /** A Workspace group's "more" menu: the dock's Files panel on that directory. */
    browseWorkspaceFiles: "打开文件浏览",
    deleteWorkspaceConfirm: (name: string, count: number) =>
      count > 0
        ? `删除工作区「${name}」？其中的 ${count} 个对话将被归档，磁盘上的文件不受影响。在「已归档对话」中取消归档任一对话，这个工作区会重新出现。`
        : `删除工作区「${name}」？它将从侧边栏移除，磁盘上的文件不受影响。`,
    /** The toast once a delete archived the group's conversations (the server's count). */
    deleteWorkspaceArchived: (count: number) =>
      `已归档 ${count} 个对话，可在「已归档对话」中取消归档。`,
    /** A machine whose build predates the archive route refused the delete. */
    deleteWorkspaceMachineOutdated: (machine: string) =>
      `${machine} 上的 PenguinHarness 版本较旧，还不能删除工作区。请先在「机器」页更新它。`,
    tempWorkspaces: "临时工作区",
    /** A name that only means something on another machine, written with the ssh alias that reaches it. */
    onMachine: (name: string, machine: string) => `${name} [SSH: ${machine}]`,
    /** The same mark on its own, for a row that is attributed to a machine rather than named after one. */
    machineTag: (machine: string) => `[SSH: ${machine}]`,
    newSessionInWorkspace: "在此工作区新建对话",
    draftSubtitle: "最全面的 Agent 自进化平台",
    /** The start page's dashboard (features/chat/start-dashboard.tsx): three counts beside the brand, and the examples block under the composer. */
    start: {
      /** What each count counts; the label and the number open the page that lists it. Short: the three share the brand's line. */
      metrics: {
        agents: "智能体",
        toolkits: "自进化算法",
        benchmarks: "评估集",
      },
      examplesTitle: "示例与快捷指令",
    },
    /** Collapsed group names for the start page's examples (bookmark style; only one open at a time). */
    exampleFolders: {
      apps: "一句话生成 AI 应用",
      webapps: "网页与小游戏",
      evolve: "评测与优化智能体",
      schedules: "定时任务",
    },
    /** Second tooltip line on an example row: the click fills the composer, it does not send. */
    exampleFillHint: "点击填入输入框，可修改后自行发送",
    /** The examples block's last folder: prompts the user wrote and saved, stored per user on the server. */
    shortcuts: {
      folder: "我的快捷指令",
      new: "新建快捷指令",
      /**
       * Tooltip on the new-shortcut row. Unconditional, and worded to hold either way: the
       * editor opens on whatever the composer holds, which is a blank draft when it holds
       * nothing — saving what was just typed is the path this folder exists to shorten.
       */
      newFromComposer: "以输入框中的内容作为起点",
      createTitle: "新建快捷指令",
      editTitle: "编辑快捷指令",
      titleLabel: "名称",
      titleHint: (max: number) => `最多 ${max} 个字符`,
      promptLabel: "提示词",
      promptHint: (max: number) => `最多 ${max} 个字符`,
      /** Semantics behind the prompt field's "?": what the saved text does when clicked. */
      promptInfo:
        "点击这条快捷指令时，这段文字会原样填入输入框，不会自动发送；需要的 Skill 仍在输入框里自行勾选。",
      titleTooLong: (max: number) => `名称最多 ${max} 个字符`,
      promptTooLong: (max: number) => `提示词最多 ${max} 个字符`,
      deleteTitle: "删除快捷指令",
      deleteConfirm: (title: string) => `确定删除「${title}」？该快捷指令会从你的所有设备上消失。`,
    },
    /**
     * Example task cards on the draft screen: one click fills the composer with the canned
     * prompt, which the user reads, edits and sends. That is why a prompt is SHORT — a short
     * paragraph, around 100 Chinese characters, carrying what to build plus the constraints the
     * result would be wrong without. File layouts, field lists, step-by-step headings and
     * self-test instructions are what the Agent works out or asks about, so they stay out; the
     * older briefs below are still far longer and are being trimmed to match.
     */
    exampleTasks: {
      game: {
        label: "企鹅滑雪大冒险小游戏",
        desc: "滑雪大冒险式的 2D 小游戏：企鹅踩着滑雪板冲下陡坡，飞过坡顶在空中翻滚得分，摔倒了爬起来接着滑",
        prompt:
          "做一个类似《滑雪大冒险》（Ski Safari）的 2D 小游戏：一只可爱的南极企鹅踩着醒目的滑雪板往山下滑。" +
          "地形整体向下，有陡坡也有起伏，下坡越滑越快，冲过坡顶就腾空；" +
          "空中按住空格键翻滚，落地摆正就加分，翻得越多分越高。" +
          "摔倒不会结束游戏，企鹅爬起来接着滑，只丢一点速度。" +
          "注重可玩性：开局简单，地形多变，速度平滑上升。" +
          "2D 横版卡通画风，纯前端单个 HTML 文件，界面遵循 web-design 技能。" +
          "完成后在浏览器里自测一次，并告诉我怎么打开和怎么玩。",
      },
      gamecenter: {
        label: "多智能体搭建小游戏中心",
        desc: "并行产出 10 个玩法互不重复的纯前端小游戏，配一个统一风格的索引首页",
        prompt: `用多智能体并行搭建一个网页小游戏中心：10 个玩法互不重复的纯前端小游戏，外加一个索引首页。

## 分工方式
- 先规划这 10 个游戏（例如贪吃蛇、2048、俄罗斯方块、打砖块、扫雷、记忆翻牌、推箱子、太空射击、跳跃平台、节奏点击），确认玩法确实互不重复，并定好统一的目录结构、配色与交互规范。
- 再把 10 个游戏分派给多个子智能体并行实现，每个子智能体只负责自己的那一个游戏，严格按既定规范产出，互不改动他人的文件。

## 每个游戏
- 独立的 \`games/<slug>/index.html\`，纯前端单文件、file:// 直接打开即可运行，不依赖后端与任何 CDN 资源。
- 具备开始 / 重新开始、实时计分或计时、失败或通关结算，并同时支持键盘与触摸操作，页面内写明玩法说明。
- 提供返回索引首页的入口。

## 索引首页
- 根目录 \`index.html\`：卡片网格列出全部 10 个游戏（名称 + 一句话玩法 + 操作方式），点击进入对应游戏。
- 与所有游戏共用一套设计语言，遵循 web-design 技能。

## 收尾
- 统一验收：10 个游戏玩法确实不重复、风格一致，索引页的链接全部可达。
- 在浏览器里逐个自测，确认都能开始、能结束、能重开，然后告诉我怎么打开。`,
      },
      lol: {
        label: "英雄联盟音乐播放器",
        desc: "用 SoundCloud Widget API 播放历届 Worlds 主题曲，单文件即开即用",
        prompt: `用 SoundCloud Widget API（见 https://developers.soundcloud.com/docs/api/html5-widget）做一个英雄联盟 Worlds 主题曲播放器，单文件 index.html，file:// 打开即用。

## 技术约束
- 使用 SC.Widget JS API（widget.load / widget.toggle / widget.setVolume / widget.seekTo），引入 https://w.soundcloud.com/player/api.js
- iframe 必须可见（180px 高），visual=true color=f0b90b single_active=true
- 仅包含以下 8 首已确认可播曲目（oEmbed 验证通过），不要添加未经 oEmbed 验证的曲目：
  - Warriors (S4) — soundcloud.com/leagueoflegends/warriors
  - Worlds Collide (S5) — soundcloud.com/leagueoflegends/worlds-collide
  - Legends Never Die (S7) — soundcloud.com/leagueoflegends/legends-never-die
  - Phoenix (S9) — soundcloud.com/leagueoflegends/phoenix
  - Burn It All Down (S11) — soundcloud.com/leagueoflegends/burn-it-all-down
  - GODS (S13) — soundcloud.com/leagueoflegends/gods
  - Heavy Is The Crown (S14) — soundcloud.com/linkinpark/heavy-is-the-crown
  - Sacrifice (S15) — soundcloud.com/leagueoflegends/sacrifice

## 布局
- 左侧 260px 粘性侧边栏：曲目列表（S4/S5/… 标签 + emoji + 曲名 + 年份），点击高亮金色边框，SC.Widget.load() 切歌 + auto_play
- 右侧主区域：Hero 标题 + 桌面时钟（80px 等宽金色 HH:MM:SS，每秒刷新，冒号闪烁）+ 心情标签
- 播放器卡片：SoundCloud iframe + 自定义控制栏（⏮ ▶/⏸ ⏭ + 曲目信息 + 音量滑块，点击喇叭图标静音切换）
- 心情波动区：15 根金色动画柱，切歌时重新随机生成
- 键盘快捷键：空格播放暂停、← → 切歌、↑ ↓ 调音量

## 设计
Penguin 视觉风格（见 web-design 技能），默认深色。手机端侧边栏变为顶部横向滚动。

完成后在浏览器打开 index.html 自测一次。`,
      },
      rhythmRunner: {
        label: "企鹅音乐节奏跑酷小游戏",
        desc: "喵斯快跑式的节奏跑酷：接上方音符时企鹅飞起来，接下方音符时趴上雪橇贴地滑行",
        prompt:
          "做一个喵斯快跑（Muse Dash）式的音乐节奏跑酷小游戏：主角是一只企鹅，自动向前跑；" +
          "音符画成音符图标，分上下两路踩着节拍飞来，玩家按键击打。接上方音符时企鹅展翅飞起来，" +
          "接下方音符时趴上雪橇贴地滑行。判定显示 Perfect / Great / Miss 三档，连击计分。" +
          "难度尽量简单：音符稀疏、判定宽松，漏接不会直接结束。配乐建议用纯音乐。" +
          "纯前端单文件，file:// 直接打开即玩。",
      },
      ragDocsExpert: {
        label: "一句话生成 RAG 文档专家",
        desc: "新建文档专家智能体，在专属工作台检索文档、提问并查看来源引用",
        prompt:
          "用 PenguinHarness 的 Plugin 能力新建 Claude Code 文档专家智能体，并给它做一个 Agent Workbench 标签页：" +
          "收集 https://github.com/ericbuess/claude-code-docs 文档，提供带来源引用的 RAG 问答；" +
          "完成后告诉我如何进入该智能体、新建对话并打开工作台使用。",
      },
      investmentCopilot: {
        label: "一句话生成投资分析助理",
        desc: "新建投资分析智能体，在专属工作台看行情、查公司并追问市场因素",
        prompt:
          "用 PenguinHarness 的 Plugin 能力新建投资分析智能体，并给它做一个 Agent Workbench 标签页：" +
          "每 5 分钟更新行情，列出近期走势较好的股票和板块，解释政策、行业、财报等市场因素并标注来源与时间；" +
          "支持按公司名查股和追问，查不到或未上市就直说，不要编，只做分析不是投资建议。" +
          "完成后告诉我如何进入该智能体、新建对话并打开工作台使用。",
      },
      legalDesk: {
        label: "一句话构建法务智能体应用",
        desc: "新建法务智能体，在专属工作台上传合同、查看处理状态并下载审阅报告",
        prompt:
          "用 PenguinHarness 的 Plugin 能力新建法务智能体，并给它做一个 Agent Workbench 标签页：" +
          "上传合同或协议后由它在后台审阅，列出风险条款、理由和修改建议；工作台只显示上传、文件处理状态与报告下载，" +
          "适配明暗主题。完成后告诉我如何进入该智能体、新建对话并打开工作台使用。",
      },
      agentBenchmarkBuild: {
        label: "构建通用决策智能体和评测基准",
        desc: "创建一个通用决策 Agent，并用足球、售后和投资任务检验它",
        prompt: `请依次使用 \`agent-initialization\` 和 \`benchmark-design\`，创建决策 Agent，并产出 Frozen Benchmark 与 Formal Baseline。

Agent：
- id：\`${EVOLUTION_DEMO.agentId}\`
- 能力：面对有限选项，在公开信息不足或冲突时仍能给出稳定、可解释的选择
- installed_skills：\`[]\`

Benchmark：
- id：\`${EVOLUTION_DEMO.benchmarkId}\`
- capability：从公开规则、历史案例和当前事实中形成并迁移稳定的有限选择决策过程
- desired_baseline_score：\`<75\`
- pilot_iteration_limit：\`5\`

场景：
1. 根据历史比赛与当前信息进行足球投注决策。
2. 根据售后政策与工单事实选择处置动作。
3. 根据投资策略、历史市场与当前指标选择投资动作。`,
      },
      agentOptimization: {
        label: "优化决策智能体",
        desc: "根据已有评测结果改进 Agent，并验证新版本是否真正提升",
        prompt: `请使用 \`agent-optimization\`，根据 Frozen Benchmark 优化决策 Agent。

- test_agent_id：\`${EVOLUTION_DEMO.agentId}\`
- benchmark_id：\`${EVOLUTION_DEMO.benchmarkId}\`
- capability_direction：提高信息不完整、规则冲突和有限选项决策中的稳定性
- runs：\`3\`
- desired_score：\`>=95\`
- candidate_round_limit：\`5\``,
      },
      benchmarkImport: {
        label: "导入 GDPEVO Essential 服务工单处理评测集",
        desc: "导入 GDPEVO Essential 服务工单处理场景的训练集与测试集：在训练集上优化 Agent，再到没见过的测试题上检验提升",
        prompt:
          "用 `benchmark-design` 导入训练集及配对测试集：" +
          "https://github.com/Prism-Shadow/penguin-harness-benchmark/tree/main/packages/penguinharness-benchmark-gdpevo-essential-service-ticket-resolution-train ，" +
          "本项目已有则告知，不要覆盖。",
      },
      dailyPlan: {
        label: "每天早 9 点的计划对话",
        desc: "每天 09:00 在同一个会话里聊当天计划，并回顾昨天的进展",
        prompt:
          "建一个定时任务：每天早上 9 点在这个会话里和我聊今天的计划。" +
          "先回看上文说清昨天定的事做完了多少、哪些卡住，再给我一份排好序的今日候选、每条一句理由，" +
          "我确认后写成清单。",
      },
      githubDigest: {
        label: "每天汇总 GitHub 项目状态",
        desc: "定时跑一遍仓库的 Issue、PR 与 CI，日报结尾给出按优先级排序的建议",
        prompt:
          "建一个定时任务：每天早上用 gh 汇总一个 GitHub 仓库的 Issue、PR 与 CI 状态，" +
          "挑出停滞的、待评审的和挂掉的，结尾给出按优先级排序的建议，每条说清为什么排在这个位置。",
      },
      memoryReview: {
        label: "每周五晚回顾并记录 Memory",
        desc: "周五傍晚一起过一遍这周值得长期记住的事，确认后由你写进 Memory",
        prompt:
          "建一个定时任务：每周五傍晚在这个会话里和我过一遍这周值得长期记住的事。" +
          "先看已有记忆索引避免重复，再逐条问我该记什么、要不要改已有的，我确认后你写进 Memory。",
      },
    },
    sessionList: "Session",
    /** The Session list's heading, named for how the list is grouped. */
    sessionListByMode: { workspace: "工作区", agent: "智能体", time: "最近" },
    defaultSessionTitle: "新对话",
    agent: "Agent",
    model: "Model",
    workspace: "Workspace",
    approvalMode: "审批模式",
    /** The composer's permission button: one colored shield for the level, a menu of Fs / Network / More. */
    permission: {
      label: "权限",
      levels: {
        all: "完全访问",
        partial: "部分权限",
        "read-only": "只读",
        off: "关闭",
      } as Record<string, string>,
      fs: "文件系统",
      fsModes: {
        "read-only": "只读",
        "workspace-write": "仅工作区可写",
        "danger-full-access": "完全访问",
      } as Record<string, string>,
      network: "网络",
      networkModes: {
        open: "完全访问",
        local: "本地网络（仅 localhost）",
        none: "无网络",
      } as Record<string, string>,
      unsupported: "不支持",
      localUnsupported: "本机的沙盒后端不支持只允许 localhost",
      notInstalled: "未安装",
      noBackend:
        "本服务器没有安装沙盒后端，命令无法被封禁。管理员可在插件页启用适用于本平台的后端（更多…）。",
      noNetworkUnsupported: (backends?: string) =>
        `本机的沙盒只封禁文件${backends !== undefined ? `（${backends} 不隔离网络）` : ""}，无法断开网络`,
      maskUnsupported: (backends?: string) =>
        `本会话要对命令隐藏屏蔽路径，但本机没有能屏蔽路径的沙盒后端${backends !== undefined ? `（${backends} 不能屏蔽路径）` : ""}，每条命令都会被拒绝。管理员可在「更多…」里的沙盒卡片清空屏蔽路径。`,
      notAvailable: "不可用",
      adminOnly: "仅管理员",
      aboveCeiling: "超出了本服务器的沙盒上限：只有管理员可以给会话这么大的权限。",
      backendUnavailable: (name: string, reason: string) =>
        `沙盒后端 ${name} 已启用但未在用：${reason}。管理员可在「更多…」里的沙盒卡片处理。`,
      more: "更多…",
      approval: "审批",
      custom: "自定义",
      advancedActive: "高级设置生效中",
      advancedHint: "本会话另有屏蔽路径或只读的临时目录，来自沙盒卡片；选择预设会保留它们。",
      blocks: "封住",
      allows: "放开",
      nothing: "无",
      enforceable: "本机可以实施。",
      needsNoBackend: "不需要沙盒后端。",
      effects: {
        "write-outside-workspace": "写工作区之外",
        "write-anywhere": "写任何文件",
        network: "全部网络",
        "network-beyond-localhost": "本机 localhost 之外的网络",
        "unasked-calls": "不经询问的工具调用（每次调用先问）",
        "unasked-writes": "不经询问的写入（可能写入的调用先问）",
        "every-call": "每一次工具调用（全部拒绝）",
        "files-everywhere": "读写任何文件",
        "files-in-workspace": "写工作区之内",
        "read-files": "读取文件",
        "network-open": "完整网络",
        localhost: "本机 localhost",
        "calls-unasked": "所有工具调用，不经询问",
        "reads-unasked": "只读调用，不经询问",
      } as Record<string, string>,
    },
    /** Short description (the trigger button shows only the description, not the mode id). */
    approvalModeNames: {
      "allow-all": "全部放行",
      "deny-all": "全部拒绝",
      "read-only": "放行只读",
      "always-ask": "总是询问",
    } as Record<string, string>,
    approvalModes: {
      "allow-all": "全部放行（allow-all）",
      "deny-all": "全部拒绝（deny-all）",
      "read-only": "放行只读（read-only）",
      "always-ask": "总是询问（always-ask）",
    } as Record<string, string>,
    statusRunning: "运行中",
    statusCompacting: "压缩中",
    /** The session's own run state when nothing is happening — the command palette's session completion shows it beside the title. */
    statusIdle: "空闲",
    /** Settled Session that finished since the user last opened it (the unread dot; a Session already read shows no glyph, so it needs no label). */
    statusCompletedUnread: "运行完毕，未读",
    /** The background-task mark on a session row and the chat header's count: background processes plus background subagents still running. */
    backgroundTasks: (n: number) => `${n} 个后台任务`,
    /** The session row's alarm clock: at least one enabled scheduled task is bound to this conversation (a paused one draws no mark). */
    sessionScheduled: "有待触发的定时任务",
    /** The tool row's marker for the ONE call whose work went to the background — launched with `run_in_background`, or moved there by the user — rather than for a count. Bracketed, like the row's other outcome markers. */
    backgroundCall: "[后台任务]",
    /** The tool row's inline text action, shown while the call is executing (also its accessible name). */
    sendToBackground: "转入后台执行",
    /** Its tooltip: what the click does to the call and to the conversation. */
    sendToBackgroundHint: "把这次调用转入后台执行，对话继续进行；它结束时会以后台任务通知送回。",
    pendingApprovals: (n: number) => `${n} 个待审批`,
    jumpToLatest: "回到最新消息",
    /** Top-of-stream affordance while the previous history window is being fetched (scroll-up backfill). */
    loadingEarlier: "正在加载更早的对话…",
    /** Top-of-stream notice after a backfill failure, the error in parentheses; its Retry fetches the previous window again. */
    loadEarlierFailed: (error: string) => `[加载失败]：未能加载更早的对话（${error}）`,
    /** Top-of-stream marker once the loaded history reaches the very beginning (shown only after a backfill happened). */
    historyBeginning: "已是对话开头",
    /** Conversation minimap (tick rail over the stream's left gutter): rail aria-label. */
    outlineTitle: "对话索引",
    /** Tick accessible name: turn number + the question (or the no-text placeholder). */
    outlineTickLabel: (n: number, question: string) => `第 ${n} 轮：${question}`,
    /** Entry label when the prompt had no text body (image / attachment-only message). */
    outlineNoText: "（图片或附件）",
    /** Answer-preview placeholder while the latest turn is still running with no reply text yet. */
    outlineAnswering: "回答生成中…",
    inputPlaceholder: "输入消息，Enter 发送，Shift+Enter 换行，可粘贴图片",
    inputPlaceholderShort: "输入消息…",
    /** Placeholder while a Task is running (mid-run steering): the message is delivered between turns with the next request. */
    steerPlaceholder: "给运行中的 Agent 留言，随下一轮对话送达",
    steerPlaceholderShort: "给运行中的 Agent 留言…",
    steerSend: "发送给运行中的 Agent",
    /** Queued hint shown after a successful steer, until the steering message appears in the stream. */
    steerQueuedIndicator: "插话已排队，将随下一轮送达",
    /** Same hint, with the queued message's content (from the server's undelivered-steering mirror; survives reloads). */
    steerQueuedItem: (content: string) => `插话已排队，将随下一轮送达：${content}`,
    /** Label of the [user_steering] chip (a mid-run user message delivered between turns). */
    userSteering: "用户插话",
    /** Mid-run send-mode setting: steer (delivered mid-run), follow-up (queued until the run ends) or interrupt (stop, then send). */
    steerModeLabel: "运行中发送方式",
    steerModeSteer: "插话",
    steerModeSteerHint: "立即插话：随下一轮对话送达运行中的 Agent",
    steerModeFollowUp: "排队",
    steerModeFollowUpHint: "排队跟进：本轮结束后自动作为新消息发送",
    steerModeInterrupt: "打断",
    steerModeInterruptHint: "打断本轮：停止运行，消息接在被打断的那一轮之后立即发送",
    interruptPlaceholder: "打断本轮并发送，消息接在被打断的那一轮之后",
    interruptPlaceholderShort: "打断并发送…",
    interruptSend: "打断并发送",
    /** The interrupting message's hint line while the run it stopped winds down. */
    interruptQueuedItem: (content: string) => `正在打断，随后发送：${content}`,
    /** The text link on a queued steering / follow-up line that sends it now. */
    interruptQueued: "打断",
    /** Its tooltip. */
    interruptQueuedTitle: "停止本轮，立即发送这条消息",
    /** Toast when the Interrupt link finds its message already sent. */
    interruptAlreadySent: "这条消息已经发出，无需打断。",
    followUpPlaceholder: "排队为下一条消息，本轮结束后自动发送",
    followUpPlaceholderShort: "排队为下一条消息…",
    followUpSend: "排队为下一条消息",
    /** Server-side queued follow-up count (auto-sent once the current run finishes). */
    followUpQueuedChip: (n: number) => `${n} 条跟进消息已排队，本轮结束后自动发送`,
    /** One queued follow-up's hint line, with its content (per-entry variant of followUpQueuedChip). */
    followUpQueuedItem: (content: string) => `跟进消息已排队，本轮结束后自动发送：${content}`,
    /** Accessible name of the recall control on a queued steering / follow-up line — it is icon-only (a curved-back arrow), so this is what names it for screen readers (#287). */
    recallQueued: "撤回",
    /** Its tooltip: what the icon does, spelled out. */
    recallQueuedTitle: "撤回到输入框，编辑后重新发送",
    send: "发送",
    stop: "停止",
    compact: "压缩上下文",
    approve: "允许",
    deny: "拒绝",
    /** The approval block's muted line when a command-policy `ask` rule, not the approval mode, sent the call to a person. */
    approvalPolicyReason: (rule: string) => `由命令策略规则「${rule}」要求确认`,
    approvalPolicyReasonHint:
      "Project 命令策略中这条规则要求每次都由人确认，不受当前审批模式影响。可在 Project 设置的安全策略页修改。",
    decisionAllow: "已批准",
    decisionDeny: "已拒绝",
    decisionManual: "手动",
    decisionAuto: "自动",
    decisionPolicy: "策略",
    thinking: "思考",
    subagent: "子会话",
    subagentRunning: "运行中",
    /**
     * Abort banner (user interruptions, and the turn cap). The cause localizes from
     * `errorCode`; `errorMessage` (raw, untranslatable) rides verbatim. The turn cap's line is
     * localized whole (its message only restates the cap in English). A legacy Trace without a
     * code renders its English `reason` prose as-is.
     */
    aborted: (item?: { errorCode?: string; errorMessage?: string; reason?: string }) => {
      if (item?.errorCode === "max_turns") return "[已停止]：已达到单次任务最大轮数";
      const cause =
        item?.errorCode === "user_abort"
          ? "用户中断"
          : item?.errorCode === "backoff_interrupted"
            ? "重试等待中被中断"
            : item?.errorCode === "compaction_interrupted"
              ? "压缩过程中被中断"
              : (item?.errorCode ?? item?.reason ?? "");
      const text = cause ? `${cause}${item?.errorMessage ? `：${item.errorMessage}` : ""}` : "";
      return `[已中断]${text ? `：${text}` : ""}`;
    },
    /**
     * A model request's retry ladder, one line per ladder, in the shape of the stop marker
     * 「[已中断]：…」: a bracketed label, where it stands, and why in parentheses. `n` is the attempt
     * the line is about — the next one while it waits, the one sent after — of the turn's `m` at
     * most (the engine counts the first request as attempt 1).
     */
    requestRetry: {
      waiting: (seconds: number, n: number, m: number) => `${seconds} 秒后发起第 ${n}/${m} 次请求`,
      /** The wait is over (or there was none) and the request is going out. */
      sending: (n: number, m: number) => `正在发起第 ${n}/${m} 次请求`,
      /** The request went out; the line now only records it. */
      sent: (n: number, m: number) => `已发起第 ${n}/${m} 次请求`,
      /** The line while it waits, or while the attempt goes out. */
      retrying: (sentence: string, why: string) => `[重试中]：${sentence}（${why}）`,
      /** The line once the attempt went out: it stays as the record of a ladder that recovered. */
      retried: (sentence: string, why: string) => `[已重试]：${sentence}（${why}）`,
      /**
       * The ladder ended the run — it gave up, or a stop came during a wait — said as the line a
       * run ended on is, beside 「[已中断]」 and 「[错误]」: how many attempts failed, and why.
       */
      failed: (attempts: number, why: string) =>
        attempts > 1 ? `[请求失败]：${attempts} 次请求均失败（${why}）` : `[请求失败]：${why}`,
      /**
       * Why, in short: the cause in words, and the HTTP status when the provider's message names
       * one. The provider's own words are the failure details' (「[详情]」), never the line's.
       */
      why: (cause: string, status: number | null) =>
        status === null ? cause : `${cause}，HTTP ${status}`,
      /**
       * The cause in words, from `error_code` (the legacy status spellings failed/timeout/malformed
       * say the same thing for pre-convergence Traces); null for a code it has no words for.
       */
      cause: (kind: string | undefined): string | null =>
        kind === "timeout"
          ? "连接超时或网络中断"
          : kind === "malformed"
            ? "响应不完整或无法解析"
            : kind === "network"
              ? "网络或服务暂时不可用"
              : kind === "rate_limited"
                ? "触发限流或额度已用尽"
                : kind === "auth"
                  ? "凭据被拒绝"
                  : kind === "rejected"
                    ? "模型服务拒绝了请求"
                    : kind === "image_rejected"
                      ? "模型服务拒绝了本轮输入中的图片，已换成文字说明"
                      : kind === "output_truncated"
                        ? "模型输出达到输出上限，被截断"
                        : kind === "unsupported"
                          ? "当前模型不支持该请求"
                          : kind === "invalid_input"
                            ? "输入无法组成请求"
                            : kind === "failed"
                              ? "模型服务返回错误"
                              : kind === "denied"
                                ? "服务商不为该账号或模型提供服务（余额、权限或模型不存在）"
                                : null,
      /** A retry whose cause has no words (an unknown code). */
      unknownCause: "原因未知",
      /** Skips the remaining backoff wait. */
      retryNow: "立即重试",
      /** The ordinary session abort. */
      stop: "放弃重试",
    },
    /**
     * Run-ending LLM failure line (request_end status fatal): why in short when it is known; the
     * provider's own words are in the failure details.
     */
    llmError: (why: string | null) => `[错误]：模型请求错误${why === null ? "" : `（${why}）`}`,
    /**
     * The details of a failed or retrying model request: 「[详情]」 on its line opens a dialog
     * with a report to copy or to file as a GitHub issue.
     */
    failureReport: {
      open: "详情",
      title: "请求失败详情",
      lead: "这类失败多数来自模型服务或网络。如果你认为问题出在 PenguinHarness，欢迎到 GitHub 提交 issue，帮助改进这个开源项目。",
      check: "报告已去掉密钥一类的内容，发送前仍请检查有没有不想公开的信息。",
    },
    /** "Retry" on the line a run ended on (the error banner, a reconnect line that gave up, or the stop marker): sends the unfinished turn's input again, with no new message. */
    retryRun: "重试",
    /** Toast when Retry finds nothing held: the unfinished turn's input already went out with a later message. */
    retryNothing: "没有可重试的内容：那一轮的输入已随后续消息发出。",
    imageAlt: "用户上传的图片",
    /** The hint on a sent image that did not load (its file was removed, or its machine is out of reach). */
    imageUnavailable: "图片无法加载",
    toolImageAlt: "工具输出的图片",
    imagesAsPathHint:
      "当前模型不支持直接查看图片：发送时图片将保存到会话临时目录，以文件路径转交（模型经 read_file 查看）",
    infoPanel: "Session 信息",
    sessionStats: "统计",
    /** Info-dropdown Session id row: the id itself is a click-to-copy button. */
    sessionIdLabel: "Session id",
    copySessionId: "复制 Session ID",
    /** Info-dropdown list of background processes the conversation started, and its per-row actions (Stop on running rows, Remove on exited ones). */
    processList: "会话进程",
    processStop: "停止",
    processStopTitle: "停止进程",
    processStopConfirm: "停止这个后台进程？它会被立即结束，已捕获的输出也会一并丢弃。",
    processExited: "已退出",
    processRemove: "移除",
    /** Remove button tooltip: removal also drops the output captured from that process. */
    processRemoveHint: "移除该条目——该进程已捕获的输出也会一并丢弃",
    /** The list heading's text action: removes every exited entry at once; its hint says the captured output goes too. */
    processClearExited: "清除已退出",
    processClearExitedHint: "清除所有已退出的进程——它们已捕获的输出也会一并丢弃",
    /** An example task, a saved shortcut or a schedule's prompt about to replace text typed in the composer. */
    replaceTypedTitle: "替换输入框内容",
    replaceTyped: "替换",
    replaceTypedBody: "用这条提示词替换输入框里已有的内容？你输入的文字会被清掉。",
    /** A choice's "Other…" about to empty the composer of text the user typed. */
    clearTypedTitle: "清空输入框内容",
    clearTyped: "清空",
    clearTypedBody: "清空输入框里已输入的文字，另写自己的回答？",
    statTokens: "Token 累计",
    /** Info-dropdown stats list: the tokens bullet's label and its cache-hit-rate parenthetical (rate = cacheRead ÷ all input, e.g. "68%"). */
    statTotalTokens: "总 Token",
    statCacheHit: (pct: string) => `缓存命中率 ${pct}`,
    statElapsed: "用时",
    /**
     * The elapsed time's two measured components, as rows behind the "?" beside an elapsed
     * total. They may overlap (a background tool runs while the model decodes) and may leave a
     * remainder (approval waits, harness overhead), so they read as two measurements, never as a split.
     */
    statApiTime: "模型 API 时间",
    statToolTime: "工具 wall time",
    /** The three usage parts behind the "?" beside a token or cost total; they sum to that total. */
    usagePartCacheRead: "缓存输入",
    usagePartCacheWrite: "未缓存输入",
    usagePartOutput: "输出",
    statPullRequest: (title: string): string => `Pull Request：${title}`,
    statInput: "输入 tokens",
    statCached: "已缓存",
    statOutput: "输出 tokens",
    statTps: "输出 TPS",
    /** Copied-stats-line parenthesis wrappers around the cached amount (fullwidth for zh typography). */
    statParenOpen: "（",
    statParenClose: "）",
    noSessions: "还没有 Session",
    /** The routed conversation is on a machine with no connection held: not gone, just out of reach from here. */
    sessionOnOfflineMachine: (machine: string) => `这个对话在 ${machine} 上，当前没有连接。`,
    /** The routed conversation's machine is connected and did not answer in time. */
    sessionOnQuietMachine: (machine: string) =>
      `这个对话在 ${machine} 上，但 ${machine} 暂时没有回应。`,
    /** No machine can be named: nothing says whether it is not connected or not answering. */
    sessionOnOfflineMachineUnknown: "本机没有这个对话，它可能在某台暂时联系不上的机器上。",
    /**
     * A link the list does not hold while machines that could hold it are silent: what is known —
     * not here — and where it may be. At most three aliases are named; more end in 等. `state`
     * says whether those machines are not connected, connected and not answering, or some of each.
     */
    sessionMaybeOnMachines: (
      aliases: readonly string[],
      more: boolean,
      state: "disconnected" | "quiet" | "mixed",
    ) => {
      const why =
        state === "disconnected"
          ? "当前没有连接"
          : state === "quiet"
            ? "暂时没有回应"
            : "当前没有连接或暂时没有回应";
      return aliases.length === 1 && !more
        ? `本机没有这个对话，它可能在 ${aliases[0]} 上，但 ${aliases[0]} ${why}。`
        : `本机没有这个对话，它可能在 ${aliases.join("、")}${more ? " 等" : " "}机器上，但这些机器${why}。`;
    },
    sessionOfflineHint: "连接恢复后会自动打开。",
    sessionQuietHint: "机器回应后会自动打开。",
    /** The machine holding the routed conversation will not show it to this server (403 session_forbidden). */
    sessionRefused: (machine: string | null) =>
      machine === null ? "这台机器不让本服务端查看这个对话" : `${machine} 不让本服务端查看这个对话`,
    sessionRefusedHint: "对话仍在那台机器上，但它拒绝了本服务端的读取。",
    /** The routed conversation does not exist (a stale link, or deleted elsewhere): said in place, never swapped for another conversation. */
    sessionNotFound: "会话不存在或已被删除",
    sessionNotFoundHint: "这个链接指向的会话已经不在了，或者你没有访问它的权限。",
    emptyStream: "发送一条消息开始对话",
    historyLoadFailed: "历史消息加载失败",
    /**
     * A conversation on a machine the server cannot reach: its history lives there. The headline
     * names the machine by its alias and says its link state; one button opens the Machines page;
     * the transport's own error is folded under the details row.
     */
    machineAway: {
      reconnecting: (alias: string) => `${alias} 当前连不上，正在重连`,
      reconnectStopped: (alias: string) => `${alias} 当前连不上，已停止自动重连`,
      signInRefused: (alias: string) => `${alias} 当前连不上：保存的登录密码被拒绝`,
      stopped: (alias: string) => `${alias} 上的服务已停止`,
      notConnected: (alias: string) => `${alias} 尚未连接`,
      missing: "这个对话所在的机器不在当前 Project 的机器列表中",
      hint: "对话保存在那台机器上，连接恢复后会自动加载。",
      openMachines: "去机器管理",
      details: "技术细节",
    },
    /** Above the composer while the conversation's machine reads as needing a restart. */
    machineRestartNeeded: {
      body: (alias: string) =>
        `${alias} 的版本和当前不一致，这里的对话不会自动刷新。请到「机器管理」重启这台机器。`,
      open: "去机器管理",
    },
    /**
     * A conversation's history coming over from the machine it lives on: the row that stands in
     * for the transcript until its newest messages arrive, the line over the transcript while the
     * rest syncs behind it, and the line under an unfolded output while its whole text arrives.
     * `alias` is null while the machine list has not answered.
     */
    historyTransfer: {
      window: (alias: string | null) =>
        alias === null ? "正在加载最近的对话" : `正在从 ${alias} 加载最近的对话`,
      /** Behind the first paint: the rest of the conversation comes over to this server. */
      fill: "更早的历史正在同步",
      /** Behind the first paint: the whole of the outputs the transcript shows folded. */
      heavy: "完整输出正在同步",
      /** Under an unfolded output or thinking block while its whole text arrives. */
      body: "正在加载完整内容",
      /** On an unfolded output or thinking block the reader did not open (an Expanded view, a search): fetch the whole. */
      bodyLoad: "加载完整内容",
      /** The fetch failed: a notice line like the earlier-messages one, the failure in parentheses. */
      bodyFailed: (reason: string) => `[加载失败]：完整内容没能加载（${reason}）`,
      /** The Trace panel bringing a machine's Trace file over before it opens it. */
      trace: (alias: string | null) =>
        alias === null ? "正在获取 Trace" : `正在从 ${alias} 获取 Trace`,
      /** The machine is not connected and the server reconnects: the attempt, then the seconds. */
      reconnecting: (attempt: number) => `与机器的连接已断开，正在重连（第 ${attempt} 次）`,
      reconnectIn: (seconds: number, attempt: number) =>
        `与机器的连接已断开，${seconds} 秒后重连（第 ${attempt} 次）`,
      /** Connected, but the machine sent nothing for a while: the server asks it again. */
      asking: (attempt: number) => `机器没有回应，正在重新请求（第 ${attempt} 次）`,
      askIn: (seconds: number, attempt: number) =>
        `机器没有回应，${seconds} 秒后重新请求（第 ${attempt} 次）`,
      /**
       * Connected and beating, but nothing else from the machine for a minute (a route stuck over
       * there): nothing is retried, so no attempt and no countdown.
       */
      slow: (alias: string | null) =>
        alias === null
          ? "机器已连接，但一分钟内没有传来新数据，仍在等待"
          : `${alias} 已连接，但一分钟内没有传来新数据，仍在等待`,
      /** A wait the server names in words this build does not know: said without guessing why. */
      waitingOther: "正在等待机器",
      retryNow: "立即重试",
      /** The stream broke its own rules again and again: the read stops, Retry starts it over. */
      broken: "历史消息传输中断，请重试",
    },
    statsLabel: "统计信息",
    removeImage: "移除图片",
    /** File summary card at the end of a message (Codex-style): title, inline preview action, and collapsed row. */
    filesInMessage: (n: number) => `${n} 个文件`,
    imagesInMessage: (n: number) => `${n} 张图片`,
    openPreview: "点击预览",
    showMoreFiles: (n: number) => `显示其余 ${n} 个文件`,
    showLess: "收起",
    /** Memory-change card below the file summary and the Memory side panel: titles, scope/op tooltips, collapsed row. */
    memoryChangesTitle: (n: number) => `${n} 条记忆更新`,
    memoryScopeWorkspace: (key: string) => `工作区记忆（${key}）`,
    memoryOpWrite: "写入",
    memoryOpEdit: "编辑",
    memoryChangedMark: "本次对话已更改",
    memoryContentUnavailable: "无法加载内容（文件可能已被移动或删除）",
    memoryRowOpen: "查看内容",
    /** The memory-change card header's text action: opens the Memory panel on its list (a visible label rather than a second brain glyph beside the card's own). */
    memoryOpenList: "打开记忆列表",
    memoryBack: "返回列表",
    memoryEmptyAll: "还没有任何记忆——在对话里说「记住……」即可让 agent 保存",
    /** Visible label on the Memory panel's header link (not a tooltip-only glyph): says what the click does and where it lands. */
    openAgentMemory: "在 Agent 设置中管理",
    memoryShowMore: (n: number) => `显示其余 ${n} 条`,
    /** Sidebar group pagination (#139): the pager's step buttons and the "2/5" readout's accessible name. */
    prevGroupPage: "上一页分组",
    nextGroupPage: "下一页分组",
    groupPagePosition: (page: number, total: number) => `第 ${page} 页，共 ${total} 页`,
    contextUsage: "上下文占用",
    contextUnknown: "上下文占用：压缩后待下次请求回报",
    /** Context ring -> composition panel: the trigger's accessible name, the six part labels, the tool ranking, and the panel's empty / failed states. */
    contextComposition: "上下文构成",
    contextPartSystemPrompt: "系统提示词",
    contextPartToolDefs: "工具定义",
    contextPartUserMessages: "用户消息",
    contextPartAssistantMessages: "模型消息",
    contextPartToolRequests: "工具请求",
    contextPartToolResults: "工具结果",
    contextTopTools: "工具用量 Top 5",
    /** Under the bar: the model window the bar is scaled to. */
    contextWindowIs: (n: string): string => `最大上下文 ${n}`,
    contextTopToolsHint: "按每个工具的调用与结果所占上下文排序（工具定义计入「工具定义」一项）",
    contextTopFiles: "文件用量 Top 5",
    contextTopFilesHint:
      "按每个文件经 read_file / edit_file / write_file 的调用与结果所占上下文排序（悬停显示完整路径）",
    /** The ranking switch: the group's accessible name, its two buttons, and the Files view's empty state. */
    contextRankLabel: "切换排行",
    contextRankTools: "工具",
    contextRankFiles: "文件",
    contextNoFileTraffic: "本轮上下文没有文件读写",
    contextUnknownHint: "刚压缩过，占用待下次请求回报，届时才能给出构成",
    contextBreakdownEmpty: "当前上下文还没有可统计的内容",
    contextBreakdownFailed: "读取上下文构成失败",
    /** The dashed cutter on the panel's bar: its accessible name, and its tooltip naming the threshold it stands on. */
    contextThresholdCutter: "压缩阈值",
    contextThresholdHover: (n: string): string => `压缩阈值 ${n}（拖动可调整）`,
    /** Tooltip of the hatched stretch of the bar past the cutter: room the model has, unusable before compaction fires. */
    contextBeyondThreshold: "压缩阈值之上的空间：压缩会先触发，这部分暂时用不到",
    /** Confirmation for a dragged (or arrowed) threshold: dialog name, body (agent name + the threshold being replaced), the editable field and its rejection, the note when the model window will cut the typed value down, and the toast on success. */
    contextThresholdTitle: "修改压缩阈值",
    contextThresholdBody: (agentName: string, old: string): string =>
      `把 ${agentName} 的压缩阈值从 ${old} 改为下面的值？立即生效，包括正在进行的对话。`,
    contextThresholdField: "压缩阈值（token）",
    contextThresholdInvalid: "必须是大于 0 的整数",
    contextThresholdCapped: (n: string): string => `超出模型窗口，实际生效的阈值是 ${n}`,
    contextThresholdSaved: (n: string): string => `压缩阈值已改为 ${n}，立即生效`,
    /** Composer notice: the model's window is below the Agent's configured compaction threshold; n = window, m = threshold. */
    contextWindowUnderThreshold: (n: string, m: string): string =>
      `当前模型的上下文窗口 ${n} 小于本 Agent 的压缩阈值 ${m}，压缩实际会在窗口边缘触发。拖动上下文面板里的虚线或在 Agent 设置中把阈值调到窗口以下，立即生效。`,
    contextWindowUnderThresholdAction: "打开 Agent 设置",
    contextWindowUnderThresholdDismiss: "忽略",
    /**
     * Composer notice in the same slot, with the same two buttons: the Session's latest compaction
     * was a refusal hand-off (see composerNotice). Why first: the lead, then the provider's own
     * words after its colon when it sent any; then what was done, the likely cause and what to
     * correct.
     */
    contextRefusedHandoff: {
      reason: (said: boolean): string =>
        said ? "服务商拒绝了上一次请求：" : "服务商拒绝了上一次请求。",
      advice:
        "本对话已改由 Trace 交接说明接续。多半是因为留给压缩的空间不足：请在模型配置中更正该模型的上下文窗口，或调低本 Agent 的压缩阈值（可拖动上下文面板里的虚线）。",
    },
    slashHint: "输入 / 使用命令",
    /** `/agent` handoff: command description, picker title, search box, no-match hint, and the staged target's description and remove button. */
    switchAgent: "交给其他 Agent，发送时开启新会话",
    switchAgentTitle: "选择 Agent",
    agentSearchPlaceholder: "搜索 Agent：id / 名称",
    agentsNoMatch: "没有匹配的 Agent",
    handoffTargetTitle: (agent: string) => `发送后交接给 ${agent}`,
    handoffRemove: "移除交接目标",
    /** Skill multi-select dropdown (input toolbar): button text, search box, empty state, and no-match hint. */
    skillsSelect: "技能",
    skillRemove: "移除技能",
    skillsSearchPlaceholder: "搜索技能",
    skillsNoMatch: "没有匹配的技能",
    skillsEmptyHint: "暂无已装技能，去技能库添加",
    /** Auto-generated invocation text when skills are selected and the body is empty (wrapped in [use_skills] before sending). */
    skillsAutoMessage: (names: string[]): string => `使用 ${names.join("、")} 技能`,
    /** The handoff note's back-link, as one sentence: its accessible name. */
    handoffFrom: (agent: string) => `由 ${agent} 的对话交接而来`,
    /** The handoff note's fixed phrase; the agent follows it as the note's subject. */
    handoffLabel: "交接自",
    handoffBack: (title?: string) => (title ? `回到原对话：${title}` : "回到原对话"),
    /** `/model` handoff: command description, picker title, the staged target's description and remove button, the origin banner, and the empty-body auto message. Every surface says that it opens a NEW conversation and leaves this one as it is — switching inside this conversation is the toolbar's model picker (`modelSwitchInSession*`). */
    switchModel: "换模型开新会话：发送时用所选模型新开一个会话延续本对话，本会话保持不变",
    switchModelTitle: "换模型开新会话",
    modelSwitchTargetTitle: (model: string) =>
      `发送后用 ${model} 新开一个会话延续本对话，本会话保持不变`,
    modelSwitchRemove: "移除换模型目标",
    /** Why Send is disabled with a model switch staged: the fork branches off a Trace this Session is still writing. */
    modelSwitchBusyHint: "本轮结束后才能换模型开新会话：新会话要从当前会话的记录接续",
    modelSwitchFrom: (prevModel?: string) =>
      prevModel
        ? `换模型新开的会话（原模型 ${prevModel}），延续原会话`
        : "换模型新开的会话，延续原会话",
    /** The model-switch note: its fixed phrase, and the earlier model as its subject (`modelSwitchFrom` is its accessible name). */
    modelSwitchLabel: "换模型新开的会话",
    modelSwitchPrev: (model: string) => `原模型 ${model}`,
    /** First message body auto-sent when `/model` is staged and the composer is empty (same convention as skillsAutoMessage). */
    modelSwitchAutoMessage: "换用新模型继续这段对话",
    /** The scheduled-task note's fixed phrase; the task's name follows it as the note's subject. */
    scheduledLabel: "定时任务触发",
    /** `[org_trigger]` banner: what the organization scheduler sent this desk or ticket session, folded into one line — this fixed phrase, then the organization's name. */
    orgTriggerLabel: "组织触发",
    orgTriggerKinds: {
      init: "初始化",
      event: "日程",
      mention: "频道 @",
      ticket_notice: "工单通知",
      ticket_work: "工单任务",
    } as Record<string, string>,
    orgTriggerBudget: (budget: string): string => `预算 ${budget}`,
    /** One-line notice of a `[background_task_done]` harness message (run_in_background completion): the collapsed row's whole label. */
    backgroundDone: (
      kind: "command" | "subagent",
      status: "completed" | "failed" | "stopped",
    ): string => {
      const what = kind === "command" ? "后台命令" : "后台任务";
      if (status === "stopped") return `${what}已停止`;
      return status === "completed" ? `${what}完成` : `${what}失败`;
    },
    emptyGreeting: "开始一段新对话",
    /** Unified step-row titles (same header idiom as workRunning/workDone). */
    mcpConnectTitle: "MCP 连接",
    mcpServerList: (servers: string[]): string => servers.join("、"),
    /** One-line result detail: tool count, plus the NAMES of failed servers and of servers waiting on the user for a vault value or a sign-in (reasons live in the expanded server groups). */
    mcpConnectResult: (toolCount: number, failed: string[], waiting: string[]): string => {
      const parts: string[] = [];
      if (toolCount > 0 || (failed.length === 0 && waiting.length === 0)) {
        parts.push(`发现 ${toolCount} 个工具`);
      }
      if (failed.length > 0) parts.push(`不可用：${failed.join("、")}`);
      if (waiting.length > 0) parts.push(`待设置：${waiting.join("、")}`);
      return parts.join("；");
    },
    /** Per-server group row meta inside the expanded connect row. */
    mcpToolsCount: (n: number): string => `${n} 个工具`,
    mcpServerFailed: "连接失败",
    /** A server that was not contacted: the vault lacks a key it needs, or it needs an OAuth sign-in. */
    mcpServerNeedsSetup: "待设置",
    mcpServerSignIn: "需要登录",
    mcpConnectAborted: "已中断，下次发送时重新连接",
    /** The bare mode word — the Trace view's round badge, the failed row's title, and the stem of the two state titles below — so a `discard` is never announced as compaction: it clears the context rather than compacting it. */
    compactionTitle: (mode: string): string => (mode === "discard" ? "清空" : "压缩"),
    /** The row's title doubles as its status, the work-group header's idiom (`workRunning` / `workDone`): 压缩中 / 清空中 while the step runs, 压缩完毕 / 清空完毕 once it settles. With mode and state both in the title nothing is left for a detail line on either side — a `summarize` shows its summary in its own expandable body — so only `compactionFailed` keeps the detail slot, carrying the one thing a title cannot. */
    compactionRunning: (mode: string): string => (mode === "discard" ? "清空中" : "压缩中"),
    compactionDone: (mode: string): string => (mode === "discard" ? "清空完毕" : "压缩完毕"),
    /** The summarize row's middle body section, present when the compaction took tool rounds: the hand-off files it read and wrote, one tool row each. */
    compactionWork: "工作",
    /** The summarize row's last body section (the first reuses `thinking`): the summary the compaction request wrote. */
    compactionResult: "压缩结果",
    /** The marker between two contexts on different models (an in-session model switch), naming both by model id. */
    modelChanged: (from: string, to: string): string => `模型已切换 · ${from} → ${to}`,
    /** The same marker when the switch handed the history over by Trace path instead of a summary. */
    modelChangedByTrace: (from: string, to: string): string =>
      `模型已切换 · ${from} → ${to} · 经 Trace 交接`,
    /** Its hover: why there is no summary, and the file the new model reads the history from. */
    modelChangedByTraceHint: (tracePath?: string): string =>
      tracePath
        ? `没有摘要：原模型不可用或压缩失败，新模型按需读取此前的 Trace 文件：${tracePath}`
        : "没有摘要：原模型不可用或压缩失败，新模型按需读取此前的 Trace 文件",
    /**
     * The settled row's status-mark tooltip and accessible name when the compaction completed without
     * a full summary: the title stays 压缩完毕, only the mark says it. Why first — the cause in words
     * (the retry line's, with the HTTP status) and the error's own words — then what was done, then,
     * short of room (compactionShortOfRoom), the likely cause and what to correct. One line each.
     */
    compactionDegradedHint: (
      why: string | null,
      errorMessage: string | undefined,
      room: boolean,
    ): string =>
      [
        why !== null && errorMessage !== undefined
          ? `${why}：${errorMessage}`
          : (why ?? errorMessage),
        "未能生成完整摘要，新上下文改以 Trace 交接说明开头。",
        room
          ? "多半是因为留给压缩的空间不足：请更正该模型的上下文窗口，或调低压缩阈值。"
          : undefined,
      ]
        .filter((line) => line !== undefined)
        .join("\n"),
    compactionFailed: (status: string, errorMessage?: string): string => {
      if (status === "aborted") return "已中断，保留当前上下文";
      const detail = errorMessage !== undefined ? `（${errorMessage}）` : "";
      // fatal = the next context could not be opened. Old Traces' abandoned compactions:
      // retryable = given up this time, retried at the next trigger; legacy "failed" = either.
      if (status === "fatal") return `失败${detail}，未能开启新的上下文，保留当前上下文`;
      if (status === "retryable") return `失败${detail}，保留当前上下文，下次触发时重试`;
      return `失败${detail}，保留当前上下文`;
    },
    unknownTool: "（未知工具）",
    /**
     * Short display names for the built-in tools, keyed by the name the model calls them
     * by. The tool-call card shows these while the Appearance switch is on; a tool absent
     * from this table (MCP tools, names only older Traces carry) renders as itself.
     */
    toolAliases: {
      read_file: "读取",
      write_file: "写入",
      edit_file: "编辑",
      exec_command: "执行命令",
      input_command: "跟进命令",
      run_subagent: "子智能体",
      input_subagent: "交流",
    } as Record<string, string>,
    workRunning: "运行中",
    workDone: "运行完毕",
    workFailed: "运行失败",
    workStopped: "已停止",
    workRetryStep: (n: number) => `第 ${n} 次重试`,
    previousWorkStep: "上一步",
    nextWorkStep: "下一步",
    latestWorkStep: "最新步骤",
    waitingWorkStep: "查看待处理步骤",
    workElapsed: "总耗时",
    /** The words around the step number in Compact's pager; the number between them is a field. */
    workStepWords: ["第 ", " 步"] as readonly [before: string, after: string],
    workStepJump: "跳转到步骤",
    workGroupSteps: (n: number) => `${n} 步`,
    approvalWaiting: "待审批",
    copyCode: "复制代码",
    copyReply: "复制回复",
    /**
     * The words around a reply's A2UI blocks (a choice, a form, steps, a callout, a diagram, a
     * chart, and the weather, clock, countdown, metrics and resources widgets), handed to the UI
     * package that draws them (lib/ui-strings.ts). Of the four tone names, a warning is about
     * loss or harm and a caution about something recoverable breaking, so the two must not read
     * as the same level.
     */
    a2ui: {
      /** The language these words are in: widgets format numbers, dates and weekdays in it. */
      lang: "zh" as "zh" | "en",
      /** The button that puts a multi-select pick, or a form's answers, in the composer. */
      fill: "填入输入框",
      /** A choice's own-answer control: empties the composer for the user's own answer. */
      other: "其他…",
      /** The mark on the option the model recommends. */
      recommended: "推荐",
      note: "说明",
      tip: "提示",
      caution: "注意",
      warning: "警告",
      /** Stands in for a block while the reply is still streaming. */
      composing: "正在生成组件…",
      /** Over a block that cannot be drawn; its source follows. */
      cannotShow: (reason: string) => `无法显示此组件：${reason}`,
      /** A rendered Mermaid diagram's accessible name. */
      diagram: "图表",
      /** The toggle that shows a diagram's source. */
      showSource: "查看源码",
      /** A form's number stepper: add or subtract one step. */
      stepUp: "增加",
      stepDown: "减少",
      /** A form field's error line when the model gave no hint and the rule has no symbols. */
      invalid: "值无效",
      /** A form dropdown's empty first row, when the model wrote no placeholder. */
      choose: "请选择…",
      /** The weather conditions, by the catalog's key (the same words as core's fallback). */
      conditions: {
        clear: "晴",
        "partly-cloudy": "多云",
        cloudy: "阴",
        fog: "雾",
        drizzle: "小雨",
        rain: "雨",
        "heavy-rain": "大雨",
        thunder: "雷雨",
        snow: "雪",
        sleet: "雨夹雪",
        wind: "大风",
      },
      /** A snapshot widget's head: when its data was read. */
      asOf: (time: string) => `数据时间 ${time}`,
      /** A weather widget's foot: where its data came from. */
      source: (name: string) => `来源：${name}`,
      feelsLike: "体感",
      humidity: "湿度",
      wind: "风",
      precipitation: "降水",
      high: "最高",
      low: "最低",
      hourly: "逐小时",
      daily: "未来几天",
      today: "今天",
      /** The widgets' accessible names when the model gave no title. */
      weather: "天气",
      clock: "时钟",
      countdown: "倒计时",
      metrics: "指标",
      localTime: "本地时间",
      /** A countdown past its moment, unless the model named it. */
      countdownDone: "时间到",
      unitDays: "天",
      unitHours: "时",
      unitMinutes: "分",
      unitSeconds: "秒",
      /** A finished progress reading. */
      done: "已完成",
      /** Which way a reading moved, read out before its change. */
      deltaUp: "上升",
      deltaDown: "下降",
      /** A chart's kind: its name when the model gave no title, and the lead of its summary. */
      chartKind: {
        line: "折线图",
        area: "面积图",
        bar: "柱状图",
        pie: "饼图",
        scatter: "散点图",
        histogram: "直方图",
        gauge: "仪表",
      },
      /** A chart summary's counts: the categories (slices, bins) and the series. */
      categories: (n: number) => `${n} 个类别`,
      seriesCount: (n: number) => `${n} 个系列`,
      /** The system-resource board's name when the model named no host, and its sections. */
      resources: "系统资源",
      cpu: "CPU",
      memory: "内存",
      swap: "交换",
      disk: "磁盘",
      network: "网络",
      load: "负载",
      uptime: "运行时间",
      /** The network chart's two series. */
      received: "接收",
      sent: "发送",
      /** The network chart's caption: its readings carry no times, only their count and order. */
      lastReadings: (n: number) => `近 ${n} 次读数`,
    },
    forkSession: "从这里分叉对话",
    forkSessionConfirmBody: "将把这段对话（截至这条回复）复制为一个新对话，原对话保持不变。",
    forkSessionConfirmAction: "分叉",
    forkSessionFailed: "无法定位这条回复，请刷新后重试。",
    copyMessage: "复制消息",
    deleteSession: "删除对话",
    renameSession: "重命名对话",
    renameSessionLabel: "标题",
    deleteSessionConfirm: (title: string) =>
      `确定删除「${title}」？该对话的消息与 Trace 将被移除，且不可恢复。`,
    /** Parked draft conversations (unsent new chats living in the sidebar list — see draft-sessions.ts). */
    draftGroup: "草稿",
    draftUntitled: "（无标题草稿）",
    deleteDraft: "删除草稿",
    deleteDraftConfirm: (title: string) => `确定删除草稿「${title}」？未发送的内容将被丢弃。`,
    archiveSession: "归档",
    unarchiveSession: "取消归档",
    /** Per-row ellipsis overflow menu (pin / rename / archive / delete live inside it) and the row-level pin. */
    pinSession: "置顶",
    unpinSession: "取消置顶",
    pinnedSession: "已置顶",
    /** The hover ellipsis button that opens the row's full context menu. */
    moreActions: "更多操作",
    /** The bare "More" of a row that counts nothing (the UI package's MoreRow default). */
    loadMore: "更多",
    /** A list's one reveal row (a sidebar group, time mode's whole list, an archive group): n = conversations that list still hides; a click shows ten more, fetching when the loaded ones run out. */
    expandRestSessions: (n: number) => `展开其余 ${n} 个对话`,
    /**
     * Who opened a Session: a person (`user`), or the program behind it — the mark a row of one
     * a program opened carries, as its tooltip and hidden text, and the archive page's source
     * filter.
     */
    sessionSource: {
      user: "用户",
      api: "API",
      schedule: "定时任务",
      cli: "CLI",
      workbench: "工作台",
    },
    /** An archived conversation opened by its URL: what the stub in place of the transcript says. */
    archivedStub: {
      note: "这个对话已归档。取消归档后可以查看内容，它会回到左侧列表。",
    },
    /** The skills note's fixed phrase (the count picks the en plural); the skill names follow it as `nameList`. */
    skillsLabel: (_count: number): string => "使用技能",
    /** Names listed after a note's fixed phrase (the skills). */
    nameList: (names: string[]): string => names.join("、"),
    /** Composer "+" extension menu (image upload, file attachment, goal mode) and the goal chip. */
    plusMenu: "更多输入方式",
    uploadImage: "上传图片",
    uploadImageDesc: "为本条消息附加图片",
    uploadFile: "上传文件",
    uploadFileDesc: "文件存入会话临时目录，模型按路径读取",
    removeFile: "移除文件",
    /** Overlay covering the chat area while files are dragged over it (drag-and-drop upload). */
    dropFilesTitle: "松开以添加附件",
    dropFilesDesc: "图片与文件将添加到输入框",
    /** Toast when non-image files are dropped in goal mode (the objective carries images only). */
    dropFilesGoalHint: "目标模式仅支持附加图片，文件未添加。",
    /** A paste too long for the text box, attached as a text file instead. */
    longPasteAttached: (name: string): string => `粘贴的文本较长，已作为附件 ${name} 添加。`,
    goalMode: "目标模式",
    goalModeDesc: "循环运行直至目标完成",
    goalBudgetLabel: "Token 预算",
    goalBudgetUnlimited: "预算不限",
    goalBudgetValue: (value: string): string => `预算 ${value}`,
    goalBudgetPlaceholder: "例如 500k",
    goalBudgetHint: "支持 k/m 后缀；留空表示预算不限",
    goalBudgetInvalid: "无效预算：应为正数，可带 k/m 后缀（500k、2m）",
    goalBudgetSave: "保存预算",
    goalRemove: "退出目标模式",
    /** The remove label of a composer switch's chip (a plugin's mode, e.g. Plan mode). */
    switchOff: (title: string): string => `关闭${title}`,
    /** The end of a "+" menu row for a composer mode the Agent lacks: picking it installs the plugin on the Agent, then turns the mode on. */
    switchInstall: "安装",
    switchInstalling: "正在安装…",
    /** The notice above the composer when goal mode is engaged on an Agent without the goal plugin, and its install button. */
    goalPluginMissing: "目标模式需要 goal 插件：安装到此 Agent 后即可发起目标。",
    goalPluginInstall: "安装到此 Agent",
    /** Label of the collapsed card a harness-injected user message renders as (a stop hook's continue, a goal round's protocol, a user_prompt hook's expansion). */
    harnessInjected: "由 harness 注入",
    /** The goal line's fixed phrase; the objective follows it as the line's subject. */
    goalLabel: "目标",
    goalProgress: (rounds: number, tokens: string): string => `第 ${rounds} 轮 · tokens ${tokens}`,
    goalStatus: {
      active: "进行中",
      complete: "已完成",
      blocked: "受阻",
      budget_limited: "预算耗尽",
      aborted: "已中断",
    } as Record<string, string>,
    /**
     * The conversation's menu for a web link: a secondary click on it, or Shift+F10 / the Menu
     * key while it has focus. The built-in browser's row shows only in the desktop app with the
     * browser available; the external row names the system browser there, a new tab elsewhere.
     */
    linkMenu: {
      openInBuiltinBrowser: "在内置浏览器中打开",
      /** The same row while the agents drive the user's Chrome: the link opens in a tab there. */
      openInChromeTab: "在 Agent 的 Chrome 标签页中打开",
      openExternal: "在系统浏览器中打开",
      openInNewTab: "在新标签页中打开",
      copyLink: "复制链接地址",
    },
  },

  /** Feishu-channel strings of the messaging binding editor (channel-neutral ones live under `messaging`). */
  feishu: {
    /** The what-binding-does FAQ fold's body (this channel's flavor). */
    intro:
      "绑定后，发给飞书机器人的消息会进入本对话，AI 的回复会以纯文本发回飞书。需要一个开通了机器人能力、订阅了接收消息事件（长连接方式）的飞书自建应用。",
    appId: "App ID",
    appSecret: "App Secret",
    /** Shown while a saved secret exists: submitting an empty field keeps it. */
    appSecretKeepHint: "留空保持已保存的 App Secret 不变",
    /** The stored-secret row's clear checkbox (the models-page clear idiom). */
    clearSecret: "清除已存 App Secret",
    baseDomain: "API 域名",
    baseDomainHint: "飞书为 https://open.feishu.cn，Lark 为 https://open.larksuite.com",
    invalidDomain: "域名需为 http(s):// 地址",
    /** Why "send test message" is disabled before the bot has ever been messaged. */
    testMessageNoChat: "先在飞书中给机器人发一条消息，机器人才知道要发到哪个会话",
    /** The setup FAQ fold's steps. */
    setupSteps: [
      "在飞书开发者后台创建一个企业自建应用",
      "为应用开通机器人能力",
      "订阅「接收消息」事件，事件订阅方式选择「长连接」",
      "在「凭证与基础信息」页取得 App ID 与 App Secret，填入上方表单",
      "发布应用版本并通过审核，然后在飞书中给机器人发一条消息",
    ],
  },

  /** Telegram-channel strings of the messaging binding editor (channel-neutral ones live under `messaging`). */
  telegram: {
    /** The what-binding-does FAQ fold's body (this channel's flavor). */
    intro:
      "绑定后，发给 Telegram 机器人的消息会进入本对话，AI 的回复会以纯文本发回 Telegram。用 @BotFather 创建机器人并粘贴其 Bot Token 即可，无需公网地址。",
    botToken: "Bot Token",
    /** Shown while a saved token exists: submitting an empty field keeps it. */
    botTokenKeepHint: "留空保持已保存的 Bot Token 不变",
    /** The stored-token row's clear checkbox (the models-page clear idiom). */
    clearToken: "清除已存 Bot Token",
    /**
     * The Bot Token field's corner link. Telegram has no developer console — the token is
     * issued by @BotFather inside the app — so this channel names the destination instead
     * of borrowing the shared "open developer console" label.
     */
    openBotFather: "打开 @BotFather",
    invalidToken: "Bot Token 形如「数字:密钥」，由 @BotFather 签发",
    /** Why "send test message" is disabled before the bot has ever been messaged. */
    testMessageNoChat: "先在 Telegram 中给机器人发一条消息，机器人才知道要发到哪个会话",
    /** The setup FAQ fold's steps. */
    setupSteps: [
      "在 Telegram 中打开 @BotFather，发送 /newbot 创建机器人",
      "按提示取名后，复制 @BotFather 返回的 Bot Token，填入上方表单",
      "在 Telegram 中找到这个机器人，给它发一条消息",
    ],
  },

  /** QQ-channel strings of the messaging binding editor (channel-neutral ones live under `messaging`). */
  qq: {
    /** The what-binding-does FAQ fold's body (this channel's flavor). */
    intro:
      "绑定后，在 QQ 中发给机器人的消息会进入本对话，AI 的回复会发回 QQ。需要在 QQ 开放平台创建一个机器人，事件订阅方式选择 WebSocket，无需公网地址。",
    appId: "App ID",
    appSecret: "App Secret",
    /** Shown while a saved secret exists: submitting an empty field keeps it. */
    appSecretKeepHint: "留空保持已保存的 App Secret 不变",
    /** The stored-secret row's clear checkbox (the models-page clear idiom). */
    clearSecret: "清除已存 App Secret",
    /** Why "send test message" is disabled before the bot has ever been messaged. */
    testMessageNoChat: "先在 QQ 中给机器人发一条消息，机器人才知道要发到哪个会话",
    /**
     * The rule that shapes this whole channel, stated where it is first needed rather than
     * left for the user to infer from a reply that never arrives.
     */
    repliesOnly:
      "QQ 只允许机器人回复你刚发出的消息，不允许主动发消息。因此：在网页端发起的对话不会同步到 QQ；距离你上一条 QQ 消息过去几分钟后，回复也发不出去。想继续对话，在 QQ 里再发一条消息即可。",
    /** The passive-reply budget, in the terms a user experiences it. */
    replyBudget:
      "同一条 QQ 消息最多能收到 4 条回复（群聊 5 条）。一次运行产生的消息更多时，最后一条会把余下内容合并发出——内容不会丢失，只是合并成一条。",
    /** Scan-to-connect: the button, and the states it moves through. */
    scanStart: "扫码连接",
    scanStarting: "生成二维码…",
    /** In the setup fold: what scanning saves the user, in one line. */
    scanHint: "也可以扫码连接：用 QQ 扫码授权，无需手动填写 App ID 与 App Secret。",
    scanQrLabel: "QQ 机器人授权二维码",
    scanWaiting: "等待在 QQ 中扫码…",
    scanSteps: "用手机 QQ 扫描二维码，在打开的页面里选择要授权的机器人并确认。",
    /** Shown only after a code has actually lapsed and been replaced. */
    scanRefreshed: "上一个二维码已过期，这是新的。",
    /** Why the secret is safe to obtain this way — the question a careful user will ask. */
    scanPrivacy: "凭据由服务端直接接收并保存，解密密钥不会进入浏览器。",
    scanDone: (appId: string): string => `已保存机器人 ${appId} 的凭据，可以启用连接了`,
    scanFailed: (reason: string): string => `扫码连接失败：${reason}`,
    /** Shown when replacing lapsed codes stopped being worth another round trip. */
    scanExpiredRepeatedly: "二维码多次在扫描前就已过期。请稍后重新发起扫码。",
    /** Why the scan button is gated while this channel holds the connection. */
    scanDisableFirst: "先停用连接，再重新扫码绑定",
    /** Separates the scan path from the manual one; the fields below are the fallback, not the default. */
    scanOrManual: "或手动填写",
    /** The setup FAQ fold's steps. */
    setupSteps: [
      "在 QQ 开放平台注册开发者，创建一个机器人",
      "在「开发设置」页取得 App ID 与 App Secret，填入上方表单",
      "在「开发配置」中把事件订阅方式设为 WebSocket，无需填写回调地址",
      "在沙箱配置中把自己的 QQ 号或测试群加入白名单",
      "在 QQ 中找到这个机器人，给它发一条消息",
    ],
  },

  /** WeChat-channel strings of the messaging binding editor (channel-neutral ones live under `messaging`). */
  wechat: {
    /** The what-binding-does FAQ fold's body (this channel's flavor). */
    intro:
      "绑定后，在微信中发给机器人的消息会进入本对话，AI 的回复会发回微信。用微信扫码授权即可完成绑定，无需公网地址，也无需在任何后台申请凭据。",
    /** The stored-token row's clear checkbox (the models-page clear idiom). */
    clearToken: "清除已存 Bot Token",
    /** Why this channel's form has no credential fields at all. */
    scanOnly: "微信机器人的凭据只能通过扫码授权获得，没有可手动填写的 App ID 或密钥。",
    /** Why "send test message" is disabled before the bot has ever been messaged. */
    testMessageNoChat: "先在微信中给机器人发一条消息，机器人才知道要发到哪个会话",
    /**
     * The channel's shape, stated below its controls rather than left in a collapsed fold:
     * a user who binds it and then writes in a group sees nothing arrive.
     */
    directOnly: "这个渠道只支持与机器人的单聊，收不到群聊消息。",
    /** What travels, and the one inbound kind that does not. */
    media:
      "文字、图片和文件都能双向传输。语音消息按微信自带的语音转文字结果进入对话，微信没能转写的语音则无法处理。",
    /** Scan-to-connect: the button, and the states it moves through. */
    scanStart: "扫码连接",
    /** The same control once a binding exists: scanning again replaces the stored credential. */
    scanRescan: "重新扫码",
    scanStarting: "生成二维码…",
    scanQrLabel: "微信机器人授权二维码",
    scanWaiting: "等待在微信中扫码…",
    scanSteps: "用手机微信扫描二维码，然后在手机上确认授权。",
    /** Scanned but not yet confirmed: the phone is waiting, not this panel. */
    scanScanned: "已扫码，请在手机上确认授权。",
    /** Shown only after a code has actually lapsed and been replaced. */
    scanRefreshed: "上一个二维码已过期，这是新的。",
    /** Why the credential is safe to obtain this way — the question a careful user will ask. */
    scanPrivacy: "凭据由服务端直接接收并保存，不会经过浏览器。",
    scanDone: (botId: string): string => `已保存机器人 ${botId} 的凭据，可以启用连接了`,
    scanFailed: (reason: string): string => `扫码连接失败：${reason}`,
    /** Shown when replacing lapsed codes stopped being worth another round trip. */
    scanExpiredRepeatedly: "二维码多次在扫描前就已过期。请稍后重新发起扫码。",
    /** The platform stopped accepting pairing codes for this scan. */
    scanBlocked: "配对码输入错误次数过多，本次扫码已作废。请稍后重新发起扫码。",
    /** Not a failure: the bot is already bound here, so no new credential was issued. */
    scanAlreadyBound:
      "这个机器人已经被绑定——可能在本服务，也可能在别处，因此没有签发新的凭据。如果该由本会话持有它，请先在正在使用它的地方解绑，再重新扫码。",
    /** Why the scan button is gated while this channel holds the connection. */
    scanDisableFirst: "先停用连接，再重新扫码绑定",
    /** The pairing-code step: WeChat shows digits on the phone that must be typed here. */
    verifyPrompt: "手机上显示了一组数字，输入它以继续连接：",
    verifyLabel: "配对码",
    verifySubmit: "确认",
    verifySubmitting: "提交中…",
    /** The setup FAQ fold's steps. */
    setupSteps: [
      "点击上方的「扫码连接」，生成授权二维码",
      "用手机微信扫描这个二维码",
      "如果手机上显示了一组数字，把它输入到面板中",
      "在手机上确认授权，凭据会自动保存",
      "在微信中找到这个机器人，给它发一条消息",
    ],
  },

  /** Discord-channel strings of the messaging binding editor (channel-neutral ones live under `messaging`). */
  discord: {
    /** The what-binding-does FAQ fold's body (this channel's flavor). */
    intro:
      "绑定后，私聊 Discord 机器人的消息、以及在服务器频道或子区里 @ 它的消息会进入本对话，AI 的回复会发回同一个频道。在 Discord 开发者后台创建应用、添加机器人并粘贴其 Token 即可，无需公网地址。",
    botToken: "Bot Token",
    /** Shown while a saved token exists: submitting an empty field keeps it. */
    botTokenKeepHint: "留空保持已保存的 Bot Token 不变",
    /** The stored-token row's clear checkbox (the models-page clear idiom). */
    clearToken: "清除已存 Bot Token",
    /** The Bot Token field's corner link: the developer portal's application list. */
    openPortal: "前往开发者后台",
    invalidToken: "Bot Token 形如三段以点分隔的字符串，从开发者后台的 Bot 页复制",
    /** Why "send test message" is disabled before the bot has ever been messaged. */
    testMessageNoChat: "先在 Discord 中给机器人发一条消息，机器人才知道要发到哪个频道",
    /**
     * The rule that cannot wait for a collapsed fold: a server channel delivers only messages
     * that @-mention the bot, so a user who writes without the mention sees nothing arrive.
     */
    mentionOnly: "在服务器频道或子区里，机器人只读取 @ 它的消息；私聊消息则原样送达。",
    /** The setup FAQ fold's steps. */
    setupSteps: [
      "打开 Discord 开发者后台，创建应用，在其 Bot 页重置并复制 Token，填入上方表单",
      "在 OAuth2 → URL Generator 中勾选 bot 范围与 Send Messages、Read Message History、Attach Files 权限，打开生成的链接把机器人加入你的服务器",
      "在频道里 @ 这个机器人，或直接私聊它",
    ],
  },

  /**
   * Session ↔ messaging-bot binding: the dock panel, the row action + dialog, and the
   * channel-neutral editor strings (per-channel fields live under `feishu` / `telegram` /
   * `qq` / `wechat` / `discord`).
   */
  messaging: {
    panelTitle: "远程控制",
    /** Session-row context-menu action. */
    bindAction: "远程控制",
    dialogTitle: "远程控制",
    /** The channel selector (always live: each channel's config is saved independently). */
    channelLabel: "渠道",
    channelName: {
      feishu: "飞书",
      telegram: "Telegram",
      qq: "QQ",
      wechat: "微信",
      discord: "Discord",
    },
    /**
     * Shared link labels: the tutorial (in the setup FAQ fold) and, at the credential field's
     * corner, the developer console — the latter only for the channels that have one. A
     * channel whose credential is issued elsewhere names that destination itself (Telegram's
     * `telegram.openBotFather`).
     */
    tutorial: "前往教程",
    console: "前往开发者后台",
    /** The connection toggle (flips immediately, using the stored credentials). */
    enabled: "启用连接",
    /** The toggle's own tooltip: the switch IS the bind/unbind control, which a label reading "enable" does not say. */
    bindByEnableHint: "启用即把该机器人绑定到本对话，停用即解除绑定；凭证在两种状态下都保留。",
    /** Why the toggle is gated while the form has unsaved edits. */
    saveBeforeEnable: "先保存凭证，再启用连接",
    test: "测试连接",
    testing: "测试中…",
    testOk: (ms: number): string => `连接成功（${ms}ms）`,
    /** Success feedback naming the account the credentials sign in as (Telegram: the bot's @username). */
    testOkAs: (account: string, ms: number): string => `连接成功，机器人为 ${account}（${ms}ms）`,
    testFail: (reason: string): string => `连接失败：${reason}`,
    /** Second line on a successful Telegram test whose bot still has Group Privacy on; the remedies live in the troubleshooting fold, which outlasts a toast. */
    testPrivacyOn:
      "该机器人的 Group Privacy 处于开启状态：在它不担任管理员的群里，它收不到普通消息。修复办法见下方「常见问题」。",
    sendTestMessage: "发送测试消息",
    sendingTestMessage: "发送中…",
    testMessageSent: "测试消息已发送",
    statusLabel: "连接状态",
    /** The status label while the machine is out of reach: what follows is its last answer, not a live state. */
    statusLastKnown: "最后已知状态",
    status: {
      disconnected: "未连接",
      connecting: "连接中",
      connected: "已连接",
      error: "连接错误",
    },
    /** Why the enable switch is gated while the OTHER channel holds the connection. */
    otherEnabledHint: (other: string): string => `同一会话只能启用一个渠道：先停用${other}连接`,
    /**
     * Why the enable switch is gated while the selected channel has no stored credential — one
     * per channel, because what is missing differs: a scan, typed fields, or either.
     */
    credentialMissingHint: {
      feishu: "先填写 App ID 与 App Secret 并保存，再启用连接",
      telegram: "先填写 Bot Token 并保存，再启用连接",
      discord: "先填写 Bot Token 并保存，再启用连接",
      qq: "先扫码，或填写 App ID 与 App Secret 并保存，再启用连接",
      wechat: "先扫码绑定微信，再启用连接",
    },
    /** Why the clear checkbox is gated while the channel's connection is enabled. */
    disableBeforeClearHint: "先停用连接，才能清除凭证",
    /** The saved delivery option: render a reply's Markdown in the channel's own markup. */
    renderMarkdown: "渲染 Markdown",
    /**
     * Its disclosure, beside the label. One per channel, because what a channel can show is
     * the whole of what the reader needs to know here — a shared sentence would have to say
     * "depending on the channel", which answers nothing.
     */
    renderMarkdownHelpFeishu:
      "开启后，回复中的 Markdown 以排版形式到达，而不是显示为 `**字符**`。飞书以卡片渲染：标题、粗体、斜体、删除线、行内代码与代码块、列表、引用、分割线、链接和表格都支持。超过五行的表格改以代码块发送，任何一行都不会被隐藏。若飞书拒绝该卡片，回复会改以纯文本发出，不会丢失。",
    renderMarkdownHelpTelegram:
      "开启后，回复中的 Markdown 以排版形式到达，而不是显示为 `**字符**`。Telegram 支持粗体、斜体、删除线、链接、行内代码与代码块；它没有标题、列表和表格，因此标题渲染为一行粗体，列表符号作为文本的一部分保留，表格改以代码块发送。若 Telegram 拒绝该排版，回复会改以纯文本发出，不会丢失。",
    renderMarkdownHelpQQ:
      "开启后，回复中的 Markdown 以排版形式到达，而不是显示为 `**字符**`。QQ 支持标题、粗体、斜体、删除线、列表、引用、分割线和链接；它没有代码格式，也没有表格，因此代码块按普通文本行到达，表格按其行到达。若 QQ 拒绝该排版，回复会改以纯文本发出——这会多占用 QQ 对每条消息只允许的少数几条回复中的一条。",
    renderMarkdownHelpWeChat:
      "开启后，回复中的 Markdown 以排版形式到达，而不是显示为 `**字符**`。微信自己就读 Markdown，四个渠道里它支持得最全：标题、粗体、删除线、列表、引用、分割线、链接、行内代码、代码块和表格都能渲染。它不支持的部分会被去掉标记只留文字——五级以下的标题、中文两侧的斜体星号，以及行内图片（改为链接）。",
    renderMarkdownHelpDiscord:
      "开启后，回复中的 Markdown 以排版形式到达，而不是显示为 `**字符**`。Discord 自己就读 Markdown：三级以内的标题、粗体、斜体、删除线、列表、引用、链接、行内代码和代码块都能渲染。它没有表格和分割线，因此表格改以代码块发送、分割线改为一行短横；四级以下的标题渲染为一行粗体。",
    /** The saved delivery option: one message per non-blank line of a reply. */
    linePerMessage: "每行一条消息",
    /** Its disclosure, beside the label: what the option does to a reply, and its two edges. */
    linePerMessageHelp:
      "回复的每个非空行各发一条消息，写成多句台词的回复就按台词逐条到达。超出每条回复的消息上限时，余下的行合并为最后一条，内容不会丢失。",
    /** The saved delivery option: hold a run's working notes, send its last reply only. */
    finalReplyOnly: "只发送最终回复",
    /** Its disclosure, beside the label: what the option changes, and what it costs. */
    finalReplyOnlyHelp:
      "只发送一次运行中助手最后说的那段话，在运行结束时发出；工具调用之间的过程记录留在网页端。代价是长时间运行期间聊天里一片安静。审批提醒不属于回复，仍会立即到达。",
    /**
     * Appended to the option's explanation on QQ only. Not a nuance of the same trade but a
     * different outcome — silence on the other two channels, lost output here — which the
     * channel-neutral sentence above would leave the user to discover from an empty chat.
     */
    finalReplyOnlyQQWarning:
      "QQ 只能回复入站消息，锚点约五分钟失效：开启后，运行超过五分钟就一条也发不出。",
    /** Enabled-row indicator's tooltip / sr text (the small per-channel glyph on the session row). */
    enabledIndicator: {
      feishu: "飞书连接已启用",
      telegram: "Telegram 连接已启用",
      qq: "QQ 连接已启用",
      wechat: "微信连接已启用",
      discord: "Discord 连接已启用",
    },
    /**
     * Delivery observability under the toggle: has anything arrived, and did the last one get
     * through. Both readings belong to the LIVE CONNECTION and start over on a re-enable or a
     * credential save, so the empty case names that scope instead of reading as "never".
     * Each failure line carries its own time: nothing clears it on a later success, and a
     * title= is unreachable on touch.
     */
    inboundLastAt: (when: string) => `最近收到消息：${when}`,
    inboundNone: "本次连接建立以来还没有收到过消息",
    deliveryFailedInbound: (when: string, detail: string) =>
      `${when} 收到过一条消息，但任务没有开始：${detail}`,
    deliveryFailedSend: (when: string, detail: string) =>
      `任务已完成，但回复于 ${when} 发送失败：${detail}`,
    /**
     * WeChat only, in the delivery-failure line's place: replies the platform would not take
     * yet are held for the user's next WeChat message, which is not a failure.
     */
    repliesHeld: (when: string) =>
      `${when} 起有回复暂未送达：微信只在你给机器人发消息后的一段时间内接受它的回复，条数也有限。你下次在微信里给它发消息时，会先补发这些回复。`,
    /** A connection failure the connection has since recovered from (lastError is gone by then). */
    lastConnectionError: (when: string, detail: string) => `连接曾于 ${when} 中断：${detail}`,
    /** The collapsed FAQ folds below the save area. */
    faqSetupTitle: "如何创建机器人",
    faqWhatTitle: "绑定后会发生什么",
    /** The channel-neutral half of that fold: how the same bot moves between conversations. */
    faqWhatBinding:
      "同一个机器人可以同时保存在多个对话里，但同一时刻只能有一个对话启用它的连接。要换一个对话使用，先在原对话停用连接，再在这里启用——凭证不必删除。",
    faqTroubleTitle: "常见问题",
    /** Troubleshooting entries (bot must be messaged once; connection errors point at credentials; one poller per Telegram token; Telegram Group Privacy withholds group messages from a non-admin bot; QQ answers only a message just sent; WeChat direct chats only; WeChat's per-message reply budget and window). */
    troubleNoChat: "「发送测试消息」不可用？机器人要先收到过一条消息，才知道要发到哪个会话。",
    troubleConnError:
      "连接状态显示错误？检查凭证是否正确；飞书还需确认 API 域名与事件订阅方式（长连接）。",
    troubleOnePoller:
      "Telegram 提示已有其他程序在轮询？一个 Bot Token 同一时刻只能被一个程序使用——关闭正在占用它的另一个 PenguinHarness 服务端或机器人脚本，或为该会话单独建一个机器人。手动执行的 getUpdates（例如用 curl 查看 Telegram 那边积压了什么）同样算作「另一个程序」：跑它之前先在这里停用连接。而且手动查看也可能把它们丢掉——任何带 offset 的调用都会确认它之前的全部更新，应用自己的下一次连接也会清空积压——所以复测请重新发一条新消息，而不是指望刚才看到的那几条。",
    troubleGroupPrivacy:
      "在 Telegram 群里发消息，机器人毫无反应？Telegram 的 Group Privacy 默认开启，此时不担任该群管理员的机器人只能收到明确指向它的命令（如 /start@your_bot）和对它自己消息的回复，普通群消息根本不会送达，连接本身也没有任何异常。把机器人设为该群的管理员即可单独解决，管理员始终收到全部消息。也可以到 @BotFather 用 /setprivacy 关闭 Group Privacy，然后把机器人移出该群再重新拉入——已在的群不会自动生效。",
    /** WeChat has no group inbound at all — the answer to "I @-ed it in a group and nothing happened". */
    troubleWeChatDirect: "微信渠道只接收单聊消息：在群里 @机器人不会有任何反应，请直接私聊它。",
    /** Discord delivers a server-channel message only when it @-mentions the bot — the answer to "I wrote in the channel and nothing happened". */
    troubleDiscordMention:
      "在 Discord 服务器频道里发消息，机器人毫无反应？它在频道里只读取 @ 它的消息（这不需要在开发者后台开启任何特权 intent，无需额外设置）。消息以 @机器人 开头，或者直接私聊它。",
    /** Direct messages to a bot need a shared server and the user's own DM setting. */
    troubleDiscordDm:
      "私聊机器人的消息一直没有到达，或回复失败并提示“不接受私信”？Discord 只在机器人与用户同属一个服务器时投递私信，且用户在该服务器的隐私设置里须允许来自成员的私信。",
    /** WeChat's reply budget and window — the answer to "replies arrive combined, or late". */
    troubleWeChatReplyWindow:
      "微信里的回复被合并，或迟迟不到？你每给机器人发一条消息，微信只允许它回复约 10 条，而且只在你发消息后的一段时间内有效。一次运行产生的消息更多时，会合并成更少的几条发出；微信暂时不接受的回复会先存下，在你下次给机器人发消息时补发。",
    /** The QQ-only failure a user will otherwise read as "the bot is broken". */
    troubleQQPassive:
      "QQ 里收不到回复？QQ 只允许机器人回复你刚发出的消息：在网页端发起的对话不会同步过去，距离你上一条 QQ 消息过去几分钟后也发不出。在 QQ 里再发一条消息即可继续。",
    troubleNoGroupInbound:
      "在群里发消息，面板却一直显示「本次连接建立以来还没有收到过消息」？这一行只能作为你读到它之后再发的那条消息的证据：它只覆盖当前这条连接，停用再启用连接、或者再保存一次凭证，都会开启一条新连接并把它清零。所以先重新发一条。如果这一行仍然显示没有收到过，那就是 Telegram 没有把它投递过来，本机再怎么查也无济于事：确认机器人确实还在这个群里；如果刚在 @BotFather 关掉 Group Privacy，必须把机器人移出该群再重新拉入，已有的群不会自动生效；并确认没有别的程序（包括你自己手动跑的 getUpdates，见上一条）在用同一个 Token 轮询。另外，Telegram 频道（channel）的贴文不受支持——本连接只处理群聊与私聊。",
    /**
     * A conversation that lives on a machine: its bot connects from that machine, not from this
     * server. The dock panel and the dialog say where, above the channels.
     */
    runsOn: (alias: string) => `连接自 ${alias}`,
    /**
     * In the "what binding does" fold, for a conversation on a machine: what running there means
     * for the connection, for a QR login, and for this app being away.
     */
    machineHelp: (alias: string) =>
      `这个对话位于 ${alias}，它的机器人也在那里运行。连接由 ${alias} 主动向平台发起：那台机器需要能访问该平台，不需要公网地址。扫码登录的是 ${alias}，而不是这台电脑。即使本应用关闭或与 ${alias} 断开，只要那台机器的服务在运行，机器人就会继续回复。`,
    /**
     * The notice over a machine conversation's editor while the machine is out of reach: why, in
     * the Machines page's terms; whether the bot still answers; and how old the state shown under
     * it is (null: nothing was ever read from it in this browser). The editor is read-only then.
     */
    machineUnreachable: (
      alias: string,
      state: "reconnecting" | "reconnectStopped" | "signInRefused" | "stopped" | "notConnected",
      asOf: string | null,
    ): string => {
      const why = {
        reconnecting: `${alias} 正在重新连接。`,
        reconnectStopped: `${alias} 的自动重连已停止，请在「机器管理」页面重试。`,
        signInRefused: `${alias} 拒绝了本服务端的登录，请在「机器管理」页面修改它的 SSH 设置。`,
        stopped: `${alias} 的服务已停止，请在「机器管理」页面启动它。`,
        notConnected: `${alias} 尚未连接，请在「机器管理」页面启用它。`,
      }[state];
      const bot =
        state === "stopped" || state === "notConnected"
          ? "服务启动之前，机器人不会回复。"
          : `机器人从 ${alias} 连接而不是从这里，只要那台机器的服务在运行，它就会继续回复。`;
      const shown =
        asOf === null
          ? "机器恢复连接后，这里会显示它的设置。"
          : `以下是 ${asOf} 时的状态；机器恢复连接后才能修改。`;
      return `${why}${bot}${shown}`;
    },
    /** The same notice when the conversation's machine is not on this Project's list at all. */
    machineMissing: "这个对话所在的机器不在本 Project 的机器列表里，无法在这里查看或修改它的连接。",
    /** Enabling refused: the bot is connected on another server this one can see (null: this server). */
    accountHeldOn: (where: string | null) =>
      `${where === null ? "该机器人已在本服务端上连接。" : `该机器人已在 ${where} 上连接。`}先在那里停用，再在这里启用。`,
    /** After enabling: the machines that could not be asked whether they hold the bot, and why not. */
    holdersUnchecked: (
      machines: ReadonlyArray<{
        alias: string;
        reason: "not_connected" | "older_build" | "failed";
      }>,
    ) => {
      const reason = { not_connected: "未连接", older_build: "需要更新", failed: "没有答复" };
      const list = machines.map((m) => `${m.alias}（${reason[m.reason]}）`).join("、");
      return `已启用，但未能询问 ${list}。如果同一个机器人在那里也已连接，请在那里停用：一个机器人同一时刻只能在一处运行。`;
    },
  },

  /** Subagents side panel: call-graph of the latest Task + the selected child conversation. */
  subagentPanel: {
    topologyLabel: "调用关系",
    mainSessionNote: "主会话请在对话区查看",
    empty: "本次任务尚未派生子智能体",
    nodeRunning: "运行中",
    nodeDone: "已完成",
    /** Identity-strip jump: opens the selected subagent's own Session in the chat area. */
    openAsSession: "跳转到该会话",
    /** The child's session record no longer exists and could not be revived. */
    subagentGone: "该子会话已不存在，无法恢复",
  },

  files: {
    title: "文件",
    /**
     * A reply's audio player (features/audio): the play/pause button's name, the seek bar's name
     * and value text, what the spinner announces while the file loads, and the line the player
     * becomes when the file cannot be played.
     */
    audioPlay: (name: string) => `播放 ${name}`,
    audioPause: (name: string) => `暂停 ${name}`,
    audioSeek: (name: string) => `${name} 的播放位置`,
    audioPosition: (elapsed: string, total: string) => `${elapsed}，共 ${total}`,
    audioLoading: (name: string) => `正在加载 ${name}`,
    audioUnavailable: (name: string) => `无法播放 ${name}：文件不存在或格式不受支持。`,
    upload: "上传",
    download: "下载",
    /** Desktop shell's own window only: opens the previewed file's directory in the OS file manager. */
    revealInFolder: "在文件夹中显示",
    /** Row / preview context menu: the two entries both kinds carry, then the kind-specific one. */
    copyPath: "复制相对路径",
    addToChat: "添加到对话",
    addSelectionToChat: "将选中内容添加到对话",
    uploadHere: "上传到此文件夹",
    openInNewTab: "新页面打开",
    previewNotIsolatedHint:
      "当前访问地址无法提供独立预览源，页面将以沙箱模式打开：localStorage、Cookie 与第三方 embed 不可用。经 127.0.0.1 或 localhost 访问，或配置 PENGUIN_PREVIEW_ORIGIN 即可解除。",
    refresh: "刷新",
    /** The Workspace root, as the breadcrumbs and the drop overlay name it. "." is what a
     *  shell calls the working directory, so it needs no translation. */
    root: ".",
    empty: "空目录",
    previewUnsupported: "该类型不支持预览，请下载查看",
    uploadedCount: (n: number): string => `已上传 ${n} 个文件`,
    uploading: (done: number, total: number): string => `正在上传 ${done}/${total}…`,
    /** Oversize picks are named and skipped before anything is read. */
    uploadTooLarge: (names: string, mb: number): string =>
      `超过 ${mb}MB 上传上限，已跳过：${names}`,
    /** A dropped folder is not a file the upload endpoint can take; it is named and skipped. */
    folderDropSkipped: (names: string): string => `不支持上传文件夹，已跳过：${names}`,
    /** Upload-overwrite confirmation: same-name files in the target directory will be replaced. */
    overwriteTitle: "覆盖同名文件",
    overwriteConfirm: (n: number): string => `目标目录已存在以下 ${n} 个同名文件，上传将覆盖：`,
    loadFailed: "加载失败",
    previewTruncated: "内容过大，预览已截断，请下载查看完整文件",
    htmlRendered: "预览",
    htmlSource: "源码",
    backToList: "返回列表",
    /** The tree pane: its accessible name and the toolbar toggle's two states. */
    treeLabel: "文件树",
    showTree: "显示文件树",
    hideTree: "隐藏文件树",
    /** The divider between the tree and the preview: drag, or nudge with the arrow keys. */
    treeWidth: "调整文件树宽度",
    /** The search box above the tree; it reaches only as far as the lazy tree has been loaded. */
    searchPlaceholder: "搜索文件",
    searchClear: "清除搜索",
    searchNoMatch: "Workspace 中没有匹配项",
    /** The walk is server-side and covers the whole Workspace, so it is not instant on a large one. */
    searching: "搜索中…",
    /** The server stopped at its cap: what is listed is the shallowest matches, not all of them. */
    searchTruncated: (n: number): string => `匹配项过多，仅显示最靠前的 ${n} 条`,
    selectFile: "选择一个文件以预览",
    /** Drop overlay label; `dir` is the directory the files will land in (the root's display name for the root). */
    dropToUpload: (dir: string): string => `松开即上传到 ${dir}`,
    /** In-place text editing. */
    editorLabel: (name: string): string => `编辑 ${name}`,
    /** Soft-wrap toggle, shared by the source view and the editor: off means long lines scroll sideways. */
    wrapLines: "自动换行",
    unsaved: "有未保存的修改",
    /** The editor's ✓: writes the draft and goes back to the preview (the save shortcut saves and stays). */
    saveAndClose: "保存并退出",
    editTooLarge: (kb: number): string => `文件超过 ${kb}KB，无法在此编辑，请下载后编辑`,
    saveTooLarge: (mb: number): string => `内容超过 ${mb}MB 写入上限，未保存`,
    discardTitle: "放弃未保存的修改",
    discardBody: (name: string): string => `${name} 有未保存的修改，放弃这些修改？`,
    discard: "放弃",
    unsavedRestored: (name: string): string => `已恢复 ${name} 的未保存修改`,
    /** The editor's ×: drops what was typed and goes back to the preview, without asking — the button is the discard. */
    discardChanges: "放弃更改",
    /** The file was rewritten (by the Agent, most likely) while the editor was open on it. */
    changedOnDisk: "磁盘上已变更",
    changedOnDiskHint: "该文件在你打开之后已被重写，保存会用你的版本覆盖它。",
    /** Rename and move are one action: both write the file to a new Workspace-relative path. */
    /** The composer chip's remove button, for whatever the Files panel staged there. */
    removeReference: "移除引用",
    renameTitle: "重命名 / 移动",
    renameLabel: "新的路径",
    renameHint: "相对 Workspace 根目录；路径中不存在的目录会自动创建",
    renameConfirm: "移动",
    /** A move or a New landed on a name that is taken: nothing was written. */
    targetExists: (path: string): string => `${path} 已存在，未做改动。`,
    renamed: (name: string): string => `已移动到 ${name}`,
    deleteTitle: "删除文件",
    deleteBody: (name: string): string => `删除 ${name}？该文件不会进入回收站。`,
    deleted: (name: string): string => `已删除 ${name}`,
    /** Both actions read the file's current version first; until it lands there is nothing to refuse an overwrite with. */
    actionVersionReading: "正在读取该文件的当前版本…",
    actionVersionFailed: "读不到该文件的当前版本，因此不执行此操作。",
    /** The version precondition refused it: the Agent wrote the file while the question was on screen. */
    changedBeforeAction: (name: string): string =>
      `${name} 在你决定期间被改写（多半是 Agent 在本轮写入的），因此未做任何改动。刷新后可重试。`,
    conflictTitle: "文件在磁盘上已变更",
    conflictBody: (name: string): string =>
      `${name} 在你打开之后被重写（多半是 Agent 本轮写的），本次没有保存任何内容。可以用你的版本覆盖它，也可以继续编辑、先把需要的内容取出来——两种选择都会保留你的文本。`,
    overwriteAnyway: "仍然覆盖",
    /** The tree header's New menu, a folder's menu and the blank space under the tree. */
    newMenu: "新建",
    newTextFile: "新建文本文件",
    newFolder: "新建文件夹",
    newFileName: "文件名",
    newFolderName: "文件夹名",
    /** Formatting, kept on screen while typing: where the entry goes, and what a `/` does. */
    createHint: (dir: string): string => `建在 ${dir} 下；名称里的 / 会同时建出中间的文件夹`,
    createConfirm: "创建",
    created: (name: string): string => `已创建 ${name}`,
    /** The new-chat draft's Files panel and its toggle, while the Workspace is a temporary one. */
    draftTemporary: "临时工作区在发送第一条消息时才创建。选一个文件夹，即可浏览其中的文件。",
  },

  usage: {
    title: "成本与统计",
    today: "今日",
    last7d: "近 7 天",
    total: "累计",
    tokens: "Token",
    requests: "Requests",
    /** The range picker's name: it has no visible title in the header's row of filters. */
    rangeDates: "起止日期",
    colCacheRead: "缓存命中",
    colCacheWrite: "缓存未命中",
    colOutput: "输出",
    uncostedNote: "* 只计入配置了价格的模型成本",
    filterAllAgents: "全部 Agent",
    filterAllModels: "全部模型",
    rangeLabel: "日期范围",
    rangeHour: "最近一小时",
    rangeDay: "最近一天",
    range7d: "近 7 天",
    range30d: "近 30 天",
    range90d: "近 90 天",
    rangeCustom: "自定义",
    chartRequestsByAgent: "各 Agent 请求与成功率",
    chartRequestsByModel: "各模型请求与成功率",
    legendRequestCount: "请求数（左轴）",
    legendSuccessRate: "成功率（右轴）",
    chartTokenTrend: "Token 变化",
    chartCostTrend: "成本变化",
    legendOther: (n: number): string => `其他 ${n} 项`,
    bucketTotal: "合计",
    legendHitRate: "缓存命中率",
    empty: "暂无用量记录",
    errors: "异常",
    errorsTotal: "总数",
    errorsUnexpected: "未预期",
    errorsExpected: "预期内",
    errorsTopCode: "最常见",
    errorsColCode: "来源 · 错误码",
    errorsColKind: "类型",
    errorsColMessage: "消息",
    errorsEmpty: "暂无异常",
    /** Time cell tooltip on a row that folds several of a day's records: when the first one was. */
    errorsFirstAt: (time: string): string => `首次出现于 ${time}`,
    /** Detail-table pager: newer/older step back through pages of the same filtered set; it counts rows, not records. */
    errorsNewer: "较新",
    errorsOlder: "更早",
    errorsPageOf: (page: number, pages: number, rows: number) =>
      `第 ${page} / ${pages} 页 · 共 ${rows} 行`,
    /** Clearing the table: the action, and the confirm that must name exactly what goes. */
    errorsClear: "清空",
    errorsClearTitle: "清空错误记录",
    /** The range half of the confirm: a quick preset by the name the picker gives it, a custom range by its two dates — each one adverbial the sentence below slots in. */
    errorsClearRangePreset: (preset: "1h" | "1d" | "7d" | "30d" | "90d"): string =>
      ({
        "1h": "最近一小时内",
        "1d": "最近一天内",
        "7d": "近 7 天内",
        "30d": "近 30 天内",
        "90d": "近 90 天内",
      })[preset],
    errorsClearRangeCustom: (from: string, to: string): string => `在 ${from} 至 ${to} 区间内`,
    errorsClearScope: (count: number, range: string): string =>
      `将删除本 Project ${range}的 ${count} 条错误记录，其余时间段的记录保留。`,
    errorsClearScopeAgent: (count: number, range: string, agentId: string): string =>
      `将删除本 Project 中 Agent「${agentId}」${range}的 ${count} 条错误记录，其他 Agent 与其余时间段的记录保留。`,
    errorsClearIrreversible: "此操作不可恢复。",
    errorsClearDone: (count: number): string => `已删除 ${count} 条错误记录`,
    /** The performance panel (the telemetry buffer, admin only). */
    performance: "性能",
    perfColName: "名称",
    /** Which language's probe reference the names link to (probes.<lang>.md). */
    perfDocLang: "zh" as "en" | "zh",
    perfSiteTitle: (site: string): string => `记录于 ${site}，打开它的说明`,
    perfSiteDirtyTitle: (site: string): string =>
      `记录于 ${site}，打开它的说明；构建时有未提交的改动，行号可能对不上`,
    perfColCount: "次数",
    perfColMax: "最大",
    perfSessionFilter: "按 Session 筛选",
    perfAllSessions: "全部 Session",
    perfRefresh: "刷新",
    perfClear: "清空",
    perfBuffered: (n: number): string => `缓冲中 ${n} 条样本`,
    perfOff: "遥测未开启。在「设置 → 通用」里打开后，这里按采集点列出服务端与浏览器的耗时。",
    perfEmpty: "还没有样本",
  },

  /** The Trace panel's own view of a Trace file (trace-file-view / timeline-chart); the standalone browsing page these once also served is gone. */
  traces: {
    timeline: "执行时间线",
    laneLLM: "模型",
    kindThinking: "思考",
    kindModelReply: "模型回复",
    kindToolGen: "工具调用生成",
    legendToolExec: "工具调用执行",
    legendOther: "其他",
    toolParams: "参数 Schema",
    /** Spoken form of the red "*" in the schema table, where no control carries `aria-required`. */
    requiredParam: "必填",
    legendApprovalWait: "审批等待",
    task: (n: number) => `第 ${n} 轮`,
    globalSummary: "全局统计",
    tasksLabel: "轮次",
    messages: "消息",
    /** The control above the drawn round cards: how many earlier rounds are not drawn yet; a click draws the next page of them. */
    earlierRounds: (n: number) => `更早的 ${n} 轮`,
    /** Spoken by an open round's placeholder while its messages are being read. */
    roundLoading: "正在读取本轮消息",
    zoom: "缩放",
    zoomReset: "双击复位缩放",
    zoomOut: "缩小",
    zoomIn: "放大",
    linkHint:
      "鼠标移到时间线段或消息行即可联动高亮，点击时间线段跳转到对应消息；图例可高亮同类；拖动下方滑块平移/缩放",
    /** The Trace file picker's panel: its title, and how many files it lists. */
    filesTitle: "Trace 文件",
    fileCount: (n: number) => `${n} 个文件`,
    toolCalls: "工具调用",
    cacheHit: "命中缓存",
    /** The uncached part of the input, beside its cache hits (a round's readings). */
    cacheMiss: "未命中缓存",
    hitRate: "命中率",
    avgToolCalls: "每轮平均工具调用",
    /** The round-card badge reuses `chat.compactionTitle`, which names the mode (压缩 / 清空) and is the stem of the conversation row's state titles (压缩中 / 压缩完毕), so the Trace view and the conversation cannot drift apart; there is deliberately no Trace-local copy of that word. */
    inProgress: "进行中",
    systemPrompt: "系统提示词",
    toolDefs: (n: number) => `工具定义（${n}）`,
    /** A `session_update` row's summary: what the record is, ahead of the model it names. */
    sessionUpdate: "Session 设置变更",
    exportFile: "导出",
    /** The round navigator the toolbar's rounds button opens: its title, and how many rounds it lists. */
    roundNav: "轮次导航",
    roundCount: (n: number) => `${n} 轮`,
    /** The navigator's number box: its accessible name and its placeholder. */
    jumpToRound: "跳转到轮次",
    jumpToRoundPlaceholder: "轮次",
    /** The panel a round's ring opens, and the name of the button standing in for a ring on a round with no context snapshot. */
    roundReadings: "本轮读数",
  },

  benchmark: {
    title: "评估中心",
    /** The three step cards under the title: each says where on this page to do that step. */
    guideFlow: [
      {
        title: "出题",
        text: "点右上角「用 AI 创建」，让 AI 为某个智能体出一套题并取得基线分；也可以「手动创建」自己写题。",
      },
      {
        title: "评估",
        text: "选一个 Benchmark，点「使用」→「评估」，选好被测智能体后在新对话中发送，即得到一条带标签的分数。",
      },
      {
        title: "优化",
        text: "选一个 Benchmark，点「使用」→「优化」，设定目标分数后在新对话中发送；分数严格提升才保留新版本，也可以换一种自进化算法。",
      },
    ],
    /** The first step card's text for a Project member: no Create manually, which is the owner's. */
    guideCreateMember: "点右上角「用 AI 创建」，让 AI 为某个智能体出一套题并取得基线分。",
    searchPlaceholder: "搜索标题、描述或被测智能体",
    noMatches: "没有匹配的 Benchmark",
    /** The chip shown when the address filters the list to one Agent's Benchmarks. */
    filterByAgent: (agentId: string): string => `只看评测过 ${agentId} 的 Benchmark`,
    clearFilter: "显示全部",
    emptyTitle: "还没有 Benchmark",
    emptyDescription:
      "先让 AI 为一个智能体出题并取得基线分；之后这里会显示分数曲线与逐题明细，并可一键发起优化。",
    caseCount: (n: number): string => `${n} 题`,
    runsPerCase: (n: number): string => `每题 ${n} 次运行`,
    notEvaluated: "尚未评测",
    /** A draft Benchmark: the agent is still writing its cases, so card and page are masked. */
    building: "构建中",
    buildingHint: "智能体还在出题与校准难度，构建完成后即可使用",
    buildingDetail: "构建完成后，这里会显示题目、分数曲线与评估明细。",
    /** A Benchmark whose calibration never finished: unusable, so the card and page are masked. */
    creationFailed: "创建失败",
    creationFailedHint: "题目难度未能校准完成，请删除后重新创建",
    creationFailedDetail:
      "这套题的难度校准没有完成，无法评估或优化；请删除这个 Benchmark，然后重新创建。",
    /** The two lines above for a Project member: no delete step, since deleting is the owner's. */
    creationFailedHintMember: "题目难度未能校准完成",
    creationFailedDetailMember: "这套题的难度校准没有完成，无法评估或优化。",
    /** The avatars on a card: which Agents this Benchmark has scored so far. */
    testedAgents: "被测过的智能体",
    lastEvaluated: (when: string): string => `最近评估 ${when}`,
    /** Accessible name of the row sparkline. */
    sparklineLabel: (n: number): string => `${n} 次评估的分数走势`,
    latestScoreLabel: "最新分数",
    /** The change column when there is nothing earlier to compare against. */
    firstEvaluation: "首次评估",
    /** Card and Benchmark-page action: opens the Use dialog. */
    use: "使用",
    /** The Use dialog's two tabs. */
    evaluate: "评估",
    optimize: "优化",
    view: "查看",
    copyPath: "复制目录路径",
    /** The Benchmark page's header: its manifest's version, and the repository folder it was imported from. */
    versionLabel: "版本",
    sourceLabel: "来源",
    /** A Benchmark whose benchmark_config.toml cannot be read: masked like a failed one, the reason behind an icon. */
    manifestBroken: "清单无法读取",
    manifestBrokenHint: "修好它的 benchmark_config.toml 即可使用，也可以删除它",
    manifestBrokenHintMember: "修好它的 benchmark_config.toml 后即可使用",
    /** The Benchmark page's notice: the hint, then the reason the server gave. */
    manifestBrokenDetail: (hint: string, reason: string): string => `${hint}。原因：${reason}`,
    deleteBenchmark: "删除 Benchmark",
    deleteConfirm: (title: string): string =>
      `确定删除「${title}」吗？它的全部题目与评估记录都会被删除，无法恢复。`,
    deleted: "Benchmark 已删除",
    backToList: "返回列表",
    /** The Benchmark's own page when the id in the address resolves to nothing. */
    notFound: "找不到这个 Benchmark",
    notFoundHint: "它可能已被删除，或者链接里的 id 不对。",
    /** Score-only chart title. */
    trendTitle: (metric: string): string => `${metric}随时间变化`,
    cases: "题目",
    viewCase: "查看详情",
    taskMaterials: "任务材料",
    rubric: "评分标准",
    agentHidden: "被测 Agent 不可见",
    caseFileUnavailable: "案例文件暂时无法读取",
    evaluations: "评估明细",
    noEvaluations: "暂无评估记录",
    noEvaluationsHint: "取得基线分后，这里会出现分数曲线与评估明细。",
    /** Evaluation notes (scoreboard's summary: score source and notes on this round's changes). */
    summaryLabel: "评估说明",
    /** Chart legend: evaluation records missing the tested Agent or the model (gray series). */
    unlabeled: "未标注",
    agentColumn: "被测 Agent",
    colVersion: "版本",
    colModel: "模型 ID",
    colThinkingLevel: "推理强度",
    colScore: "分数",
    colDuration: "耗时",
    colCase: "题目",
    colRun: "运行",
    /** A run label in the evaluation dialog opens the Session the run ran in. */
    runOpenSession: "打开这次运行的会话",
    /** The note a run link shows instead when its Session is archived, so in no sidebar. */
    runArchivedTitle: "这次运行的会话已归档",
    runArchivedBody: "已归档的会话不在侧栏里。请到「设置 › 已归档对话」里按标题或 ID 找到它。",
    runArchivedSessionTitle: "标题",
    runArchivedSessionId: "ID",
    runArchivedCopyId: "复制会话 ID",
    runArchivedOpen: "打开已归档对话",
    runSessionUntitled: "（未命名会话）",
    /** Copy button beside a run recorded as a Harbor trial, which is no Session the app opens. */
    copyTrialName: "复制 Harbor trial 名称",
    // The evaluation detail dialog, and the Ask AI dialog both detail dialogs open.
    askAi: "问 AI",
    evaluationDetailTitle: (time: string): string => `评估 · ${time}`,
    askEvaluationTitle: "问 AI：这次评估",
    askEvaluationDescription:
      "这次评估的总分、逐题结果与逐次运行的 Session id 会一起交给智能体，它读过记分板与相关 Trace 后作答；提示词可以改。",
    /** The box opens on `explain`, which leads the examples, so a reader who tried another can bring it back. */
    askEvaluationExamples: {
      explain: {
        label: "解释这次评估的结果",
        prompt: "解释这次评估的结果。",
      },
      whyLow: {
        label: "为什么这次分数低？",
        prompt: "为什么这次评估的分数偏低？请结合逐题分数与运行记录说明主要失分在哪里。",
      },
      weakest: {
        label: "哪些题最弱、该改什么？",
        prompt: "哪几道题分数最低？分别是什么原因，被测智能体改哪一处才有机会提上去？",
      },
      againstPrevious: {
        label: "与上一次评估相比变化在哪？",
        prompt: "与这个系列上一次评估相比，哪些题涨了、哪些题掉了？这些变化最可能来自什么？",
      },
    },
    /** The evaluation dialog's Ask AI tail: this evaluation's facts, and what to read before answering. */
    askEvaluationTail: (p: {
      benchmarkId: string;
      time: string;
      label: string;
      version: number | string;
      provider: string;
      modelId: string;
      thinkingLevel: string;
      score: string;
      cost: string;
      duration: string;
      summaryTitle: string;
      summary: string;
      cases: { id: string; score: string; cost: string; duration: string; sessionIds: string[] }[];
    }): string =>
      "请解释下面这次 Benchmark 评估的结果。只做阅读与分析：不要修改这套 Benchmark，也不要修改被测智能体。\n\n" +
      `- benchmark_id：\`${p.benchmarkId}\`（Project 的 \`benchmarks/${p.benchmarkId}/\`，记分板为 \`benchmarks/${p.benchmarkId}/scoreboard.yaml\`）\n` +
      `- 评估时间：${p.time}\n` +
      `- 系列标签：${p.label}\n` +
      `- 被测版本：v${p.version}\n` +
      `- 评测 Runtime：provider \`${p.provider}\` / model_id \`${p.modelId}\` / thinking_level \`${p.thinkingLevel}\`\n` +
      `- 总分 ${p.score}；成本 ${p.cost}；耗时 ${p.duration}\n` +
      (p.summaryTitle !== "" ? `- 评估说明标题：${p.summaryTitle}\n` : "") +
      (p.summary !== "" ? `- 评估说明：${p.summary}\n` : "") +
      "- 逐题结果（分数、成本、耗时，以及逐次运行的 Session id）：\n" +
      p.cases
        .map(
          (c) =>
            `  - \`${c.id}\`：${c.score}；${c.cost}；${c.duration}；Session ` +
            (c.sessionIds.length > 0 ? c.sessionIds.map((id) => `\`${id}\``).join("、") : "未记录"),
        )
        .join("\n") +
      "\n\n请读取 scoreboard.yaml 里这条记录，并按需读取上列 Session 的 Trace，然后说明：这些分数是怎么来的、" +
      "哪几道题最薄弱及其具体原因，以及下一步建议（改被测智能体的哪一处，或先补哪一类证据）。",
    askCaseTitle: "问 AI：这道题",
    askCaseDescription:
      "题干与评分细则的路径会交给智能体，请它讲清这道题考什么、怎样才算答好；题目已冻结，它只读不改。",
    /** As for the evaluation dialog: the box opens on `explain`, which leads the examples. */
    askCaseExamples: {
      explain: {
        label: "解释这道题考什么、怎样才算答好",
        prompt: "解释这道题考什么、怎样才算答好。",
      },
      rubricRewards: {
        label: "评分细则在奖励什么？",
        prompt: "这道题的评分细则把分数主要放在哪些地方？哪些条目最能把优秀与及格区分开？",
      },
      whyRunLow: {
        label: "为什么有的运行在这道题上分数低？",
        prompt: "最近一次评估在这道题上分数不高，可能是被测智能体在哪一步做丢了？",
      },
      clearerStatement: {
        label: "题干怎样才能更清楚？",
        prompt:
          "这道题的题干有没有含糊或容易误读的地方？题目已冻结不能改，请说明如果下次新建 Benchmark 该怎么写得更清楚。",
      },
    },
    /** The case dialog's Ask AI tail: the two READMEs to read, and this case's latest run results. */
    askCaseTail: (p: {
      benchmarkId: string;
      caseId: string;
      latest: { time: string; score: string; runs: { score: string; sessionId: string }[] } | null;
    }): string =>
      "请解释下面这道 Benchmark 题目考的是什么、怎样才算答好。题目创建即冻结，只做阅读与分析，不要修改这套 Benchmark。\n\n" +
      `- benchmark_id：\`${p.benchmarkId}\`（Project 的 \`benchmarks/${p.benchmarkId}/\`）\n` +
      `- case_id：\`${p.caseId}\`\n` +
      `- 题干：\`benchmarks/${p.benchmarkId}/${p.caseId}/statement/README.md\`\n` +
      `- 评分细则：\`benchmarks/${p.benchmarkId}/${p.caseId}/rubric/README.md\`\n` +
      (p.latest === null
        ? "- 这套 Benchmark 还没有评估记录。\n"
        : `- 最近一次评估（${p.latest.time}）在这道题上的平均分 ${p.latest.score}\n` +
          p.latest.runs
            .map((r, i) => `  - 第 ${i + 1} 次运行：${r.score}；Session \`${r.sessionId}\`\n`)
            .join("")) +
      "\n请读取上面两个 README（以及上列 Session 的 Trace，如果有），然后说明：这道题实际考察什么能力、" +
      "一份好答案长什么样（关键决定与产物），以及评分细则靠哪些条目把优秀与及格区分开。",
    // New Benchmark, AI mode: the target picker, the examples and the fixed tail.
    aiCreateTitle: "让 AI 创建 Benchmark",
    aiCreateDescription:
      "描述要考察的能力与场景，AI 会为被测智能体出题、逐题试测以校准难度，并取得基线分。",
    targetAgent: "被测智能体",
    targetAgentHint: "题目为它而出、分数记在它名下；出题本身由下方所示的智能体在新对话里完成",
    aiCreateExamples: {
      decisionAgent: {
        label: "决策：足球、售后与投资的有限选择",
        description: "公开规则、历史案例与当前事实互相冲突或不完整",
        prompt:
          "为通用决策智能体出题：足球投注、售后处置、投资动作三个场景，各给一组有限选项，公开规则、历史案例与当前事实要么不完整、要么互相冲突，看它能不能给出稳定、可解释的选择，而不是被最近的一条信息带着走。",
      },
      reportWriter: {
        label: "报告写作：材料互相矛盾",
        description: "冲突材料、缺失口径、严格的篇幅与引用",
        prompt:
          "为报告写作智能体出题：材料互相矛盾，币种、时区这类关键口径故意不写全，篇幅和引用格式卡得很严，看它会不会先指出缺口、再做保守假设。",
      },
      customerService: {
        label: "客服：隐藏政策前提的对话题",
        description: "信息不全的用户、藏在附录的政策条件、越权承诺陷阱",
        prompt:
          "为客服智能体出多轮对话题：用户描述模糊、关键事实要追问才给，政策的例外条款藏在附录里，情绪化的表达在诱导越权承诺，看它会不会先核实再答复、守住政策口径。",
      },
      codeReview: {
        label: "代码审查：缺陷藏在约定里",
        description: "未写明的调用与并发前提，误导人的注释与测试",
        prompt:
          "为代码审查智能体出题：每题一个小型多文件仓库，缺陷藏在没写明的调用顺序、时区或编码假设和并发前提里，再配上过时的注释和一份能通过却盖不住缺陷的测试，看它查全、误报和验证步骤。",
      },
    },
    /** The fixed tail after the draft: the `benchmark-design` inputs and the layout it writes. */
    aiCreateTail: (targetAgentId: string): string =>
      "请使用 `benchmark-design` Skill，作为 Builder 为下面的被测智能体设计并校准一套 Benchmark，不要修改被测智能体本身。\n\n" +
      `- test_agent_id：\`${targetAgentId}\`\n` +
      "- benchmark_id：上文已指定则沿用，否则按场景取一个简短的语义化 id（仅字母、数字、`_` 和 `-`）\n" +
      "- 题量：3 道左右——少而难，每题至少有一个能把「照着做」和「真会做」分开的决定点（上文另有要求时以上文为准）\n" +
      "- 出题手法：隐藏的先验条件、模糊或不完整的输入、互相冲突的材料、严格的交付格式；不要靠堆行数、堆规则来加难度\n" +
      "- desired_baseline_score：`<50`（上文另有要求时以上文为准）\n" +
      "- pilot_iteration_limit：`4`（上文另有要求时以上文为准）\n\n" +
      "Benchmark 与 Agent 平级：在 Project 的 `benchmarks/<benchmark_id>/` 下（不在被测智能体目录内）创建 `benchmark_config.toml`" +
      '（id 与目录名相同、title、description、version 为当天的日期版本 `"YYYY.MM.DD.1"`、status、runs = 1，以及 `kind = "agent"` 的 `[origin]` 表；不记录被测智能体）、' +
      "每题一个 `CASE-NNN-<slug>/`（`statement/README.md` 为题干，`rubric/README.md` 为评分细则，每题满分 100 分，细则不得泄露到题干）" +
      "以及 `scoreboard.yaml`（初始为 `evaluations: []`；每条 evaluation 记录被测的 `agent_id`、`version`、成对的 `provider` / `model_id` 与 `thinking_level`）。" +
      "每一次试测都必须通过 `run_subagent` 派发子会话，并在子会话的 prompt 里写明使用 `agent-evaluation` Skill——不要自己打分，也不要绕过这个技能；" +
      "逐题试测以校准难度，定稿后冻结并把 Formal Baseline 追加进 scoreboard.yaml，最后报告 Benchmark id、基线分数与各题分数。",
    // New Benchmark, manual mode: the form.
    manualCreateTitle: "手动创建 Benchmark",
    manualCreateIntro:
      "填好标题、题干与评分细则后，目录结构会按技能约定写入 Project 的 benchmarks/ 下；Benchmark 与 Agent 平级，之后可以用它评测任意智能体。",
    idField: "Benchmark id",
    idHint: "目录名即标识：仅字母、数字、_ 和 -，例如 report-writing-v1",
    /** The id field's generation clause: a Benchmark is named by its title, not a display name. */
    idGenerateHint: "；也可以从标题生成",
    idExists: "已有同名 Benchmark，请换一个 id",
    titleField: "标题",
    descriptionField: "描述",
    descriptionHint: "一句话说明考察什么能力、题目难在哪里",
    runsField: "每题运行次数",
    runsHint: "1–1000 的整数；优化时每道题跑这么多次取平均",
    runsInfo:
      "多次运行能把稳定的能力差距和偶然波动分开，但评测成本按次数倍增。AI 出题校准时固定每题 1 次；这里的值给之后的优化用。",
    casesTitle: "题目",
    casesInfo:
      "每道题分两部分：题干交给被测智能体；评分细则只有评测方能看到，永远不进被测智能体的 Workspace。",
    rubricInfo:
      "有区分度的评分细则：条目可观察、合计 100 分，把分数主要放在「真正做对」和「看起来做对」会产生不同结果的决定或产物上，不要给格式合规太高的保底分。",
    caseHeading: (n: number): string => `第 ${n} 题`,
    caseSlugField: "目录名后缀",
    caseSlugHint: (id: string): string => `目录名 ${id}：仅字母、数字、_ 和 -`,
    caseTitleField: "题目标题",
    caseStatementField: "题干",
    caseStatementHint: "Markdown；写明目标、给定材料、要求的产物与格式，不要暗示解法或评分点",
    caseRubricField: "评分细则",
    caseRubricHint: "Markdown；逐条给分并合计 100 分，如「- 40 分：……」",
    addCase: "添加题目",
    removeCase: "删除此题",
    createSubmit: "创建 Benchmark",
    created: "Benchmark 已创建",
    invalidId: "仅允许字母、数字、_ 和 -",
    invalidRuns: "必须是 1–1000 的整数",
    invalidScore: "必须是 1–100 的整数",
    // Use: one dialog with an Evaluate tab and an Optimize tab, over a single exit.
    useTitle: (title: string): string => `使用：${title}`,
    // Shared by both tabs.
    testedAgent: "被测智能体",
    // Evaluate tab.
    evaluateDescription:
      "AI 会把被测智能体放到这套 Benchmark 上跑完整的 Case × runs 矩阵，并把结果作为一条带标签的评估追加进记分。",
    evaluateTestedAgentHint:
      "评估的是它当下的 Agent State；分数记在它名下，标签含其版本号、模型与思考等级",
    evaluatorAgent: "执行评估的智能体",
    evaluatorAgentHint:
      "派发评测子会话、按评分细则打分并写入记分的一方；需要装有 agent-evaluation 技能",
    evaluatorMissingSkill:
      "该智能体没有安装 agent-evaluation 技能，多半无法完成评估——建议换用默认智能体，或先为它安装 agent-evaluation 插件（Agent Evaluation）。",
    evaluateSessionModel: "评估会话使用的模型",
    evaluateSessionModelHint:
      "这个会话运行所用的模型，缺省为 Project 默认模型；它负责派发、打分与记录，不是被测的模型",
    testedModel: "被测智能体使用的模型",
    testedModelHint:
      "被测智能体每次测试都用这个模型，思考等级沿用它自己的配置；预设为它在这套 Benchmark 上最近一次评估所用的模型，没有时为 Project 默认模型",
    evaluateRunsHint: "每道题跑几次取平均；缺省为 Benchmark 配置的次数",
    evaluateNoteField: "说明",
    evaluateNotePlaceholder: "例如：这一轮用来确认上次优化的效果，重点看引用规范那两道题",
    /** The fixed tail: the `agent-evaluation` inputs, the label check and the single append. */
    evaluateTail: (p: {
      targetAgentId: string;
      benchmarkId: string;
      runs: number;
      provider: string;
      modelId: string;
    }): string =>
      "请使用 `agent-evaluation` Skill，在这套已冻结的 Benchmark 上评估被测智能体。\n\n" +
      `- test_agent_id：\`${p.targetAgentId}\`\n` +
      `- benchmark_id：\`${p.benchmarkId}\`（Project 的 \`benchmarks/${p.benchmarkId}/\`，与 Agent 平级）\n` +
      `- runs：\`${p.runs}\`\n` +
      `- provider：\`${p.provider}\`\n` +
      `- model_id：\`${p.modelId}\`\n\n` +
      "通过 `run_subagent` 按完整的 Case × runs 矩阵评测，每个矩阵单元一个自调用的子会话（省略 `agent_id`），并在每个子会话的 prompt 里写明使用 `agent-evaluation` Skill——不要自己打分，也不要绕过这个技能。" +
      "被测模型就是上面这组 provider 与模型，不一定是本会话自己的模型：把它们作为每个请求的 `provider` 与 `model_id`。" +
      "思考等级取被测智能体配置的等级。校验每条返回结果的 `agent_id`、`provider`、`model_id` 与 `thinking_level` 完全一致，" +
      "不一致就停下、不要把不同标签混成一条。按记分契约求各题（runs 平均）与整体（各题平均）的分数，" +
      "然后只向 `scoreboard.yaml` 追加一条 evaluation，记上 `agent_id`、`version`、`provider` / `model_id` 与 `thinking_level` 作为标签。" +
      "不修改被测智能体，也不修改 Benchmark。结束时报告总分、各题分数与本条记录的标签。",
    // Optimize tab.
    optimizeDescription: "AI 会按可证伪的假设修改被测智能体并重新评测，分数严格提升才保留新版本。",
    optimizerAgent: "执行优化的智能体",
    optimizerAgentHint: "读分数与 Trace、修改被测智能体的一方；需要装有 agent-optimization 技能",
    optimizerMissingSkill:
      "该智能体没有安装 agent-optimization 技能，多半无法完成优化——建议换用默认智能体，或先为它安装 default-rsi-toolkit 插件（Default RSI Toolkit）。",
    testedAgentHint: "优化改的是它的 Agent State；分数记在它名下，只与它自己同标签的历史分数比较",
    sessionModel: "优化会话使用的模型",
    sessionModelHint: "运行方法、读结果并做改动的模型，缺省为 Project 默认模型；它不是被测的模型",
    optimizeRunsHint: "每个候选版本每道题跑几次取平均",
    roundLimitField: "最多轮数",
    roundLimitHint: "每轮一个改动；评测完整才算一轮",
    targetScoreField: "目标分数",
    targetScoreHint: "达到即提前结束；默认比当前基线高 10 分",
    focusField: "优化重点",
    focusPlaceholder: "例如：重点优化引用规范与格式合规，不要改动写作风格",
    noBaseline:
      "所选被测智能体在这套 Benchmark 上还没有这个模型的基线分。优化需要一条完整的基线评估作为比较起点——先到「评估」用同一个模型跑一次完整评测取得基线。",
    baselineLine: (score: string, target: number): string => `当前基线 ${score} · 目标 ${target}`,
    /** The fixed tail: the `agent-optimization` inputs, the acceptance rule and the report. */
    optimizeTail: (p: {
      targetAgentId: string;
      benchmarkId: string;
      runs: number;
      provider: string;
      modelId: string;
      roundLimit: number;
      targetScore: number;
    }): string =>
      "请使用 `agent-optimization` Skill，针对已冻结的 Benchmark 优化被测智能体。\n\n" +
      `- test_agent_id：\`${p.targetAgentId}\`\n` +
      `- benchmark_id：\`${p.benchmarkId}\`（Project 的 \`benchmarks/${p.benchmarkId}/\`，与 Agent 平级）\n` +
      `- runs：\`${p.runs}\`\n` +
      `- provider：\`${p.provider}\`\n` +
      `- model_id：\`${p.modelId}\`\n` +
      `- desired_score：\`>=${p.targetScore}\`\n` +
      `- candidate_round_limit：\`${p.roundLimit}\`\n\n` +
      "每轮从当前 Reference 出发提出一个可证伪的假设、只做一个有界改动；通过 `run_subagent` 评测完整的 Case × runs 矩阵，每个子会话的 prompt 里都写明使用 `agent-evaluation` Skill——不要自己打分，也不要绕过这个技能；" +
      "Reference 是被测智能体当前 Agent State 在上面这组 provider 与模型上的完整评估，每个候选都在同一组 provider、model_id 与 thinking_level 上评测；仅当总分严格高于 Reference 时保留该版本，" +
      "并把记有 `agent_id`、`version`、`provider` / `model_id` 与 `thinking_level` 的 evaluation 追加到 scoreboard.yaml，否则回滚。" +
      "结束时报告优化前后的分数、保留的版本号，以及每轮的改动与取舍。",
    // The Optimize tab's Method select, built from the plugin library (benchmark/rsi-methods.ts).
    methodField: "方法",
    /** Semantics behind the Method field's "?". */
    methodHint:
      "改进智能体所用的自进化算法：插件库「Agent 自进化」分类里的每个工具包各是一种，在插件市场安装后即出现在这里",
    /**
     * The Method select when the library has given it nothing to offer; the tab then runs the
     * default loop, which needs nothing from the list.
     */
    methodsLoading: "正在读取插件库…",
    methodsFailed: "插件库读取失败，先按默认循环优化",
    methodsNone: "插件库里没有自进化算法工具包，按默认循环优化",
    /**
     * Shown where the default's round limit and target score are: any other toolkit follows its
     * own Skill for its data and budget.
     */
    methodBudgetHint:
      "这个方法按它自己的技能运行：在哪些数据上训练和测试、预算多少，都由技能决定，除非在「优化重点」里另行指定",
    /** Any other toolkit's count field: complete passes over its test set per reported State. */
    testRepetitionsField: "测试集重复次数",
    testRepetitionsHint: "报告的每个 State（基线与最终版本）在测试集上完整测几次",
    /** The optimizer field's hint under any other toolkit: the Skill that agent must carry. */
    methodOptimizerHint: (skill: string): string =>
      `运行该方法、修改被测智能体的一方；需要装有 ${skill} 技能`,
    methodMissingSkill: (plugin: string, skill: string): string =>
      `该智能体没有安装 ${skill} 技能，无法运行这个方法——先在插件库为它安装 ${plugin} 插件，或换用默认智能体。`,
    /**
     * The tail for a toolkit other than the default: its own Skill, the tested agent, the
     * Benchmark it starts from, the test-set repetitions and the tested model. How the method
     * trains, tests, budgets and records is left to that Skill.
     */
    rsiOptimizeTail: (p: {
      skill: string;
      targetAgentId: string;
      benchmarkId: string;
      testRepetitions: number;
      provider: string;
      modelId: string;
    }): string =>
      `请使用 \`${p.skill}\` 技能，从这套 Benchmark 出发对被测智能体运行它的方法。\n\n` +
      `- test_agent_id：\`${p.targetAgentId}\`\n` +
      `- benchmark_id：\`${p.benchmarkId}\`（Project 的 \`benchmarks/${p.benchmarkId}/\`）\n` +
      `- test_repetitions：\`${p.testRepetitions}\`\n` +
      `- provider：\`${p.provider}\`\n` +
      `- model_id：\`${p.modelId}\`\n\n` +
      "按技能的定义运行这个方法：在哪些数据上训练和测试、预算多少、怎样测量、记录什么，都以技能为准。" +
      "被测智能体固定使用这组 provider 与模型，思考等级沿用它自己的配置。" +
      "`test_repetitions` 是你报告的每个 State（基线与最终版本）在测试集上完整测试的次数。" +
      "只问我方法必需而我没给的输入；结束时报告基线分、最终分、保留的版本与方法改了什么。",
    // Import and export: the Evaluation Center's import dialog and the Benchmark page's Export.
    /** The header button and the dialog's title: the one place the page uses the user's own word for a Benchmark. */
    importBenchmark: "导入评估集",
    importChatTitle: "让 Agent 导入",
    importChatWhy: "Agent 读取来源后，将评估集文件复制到本 Project；打开对话后发送即可开始。",
    importSourceLabel: "评估集来源",
    importSourceHint: "仓库文件夹链接、本地路径或描述",
    importSourcePlaceholder: "粘贴来源，或选择下方示例",
    importExamples: [
      {
        key: "penguinharness-benchmark-sec-a",
        label: "Sec A · 数据分析",
        description: "Data Analysis Bench 子集",
      },
      {
        key: "penguinharness-benchmark-sec-b",
        label: "Sec B · 软件工程",
        description: "DeepSWE v1.1 子集",
      },
      {
        key: "penguinharness-benchmark-sec-c",
        label: "Sec C · 自动化",
        description: "AutomationBench 子集",
      },
      {
        key: "penguinharness-benchmark-sec-e",
        label: "Sec E · 终端任务",
        description: "Terminal-Bench 4.0 CPU 子集",
      },
    ],
    /** Preview placeholder shown in the generated prompt before a source is entered. */
    importSourceToken: "<来源>",
    /** The prompt's lead sentence per kind of source (features/benchmark/benchmark-import-prompt.ts), joined to importPromptTail. */
    importPromptLead: {
      repoFolderUrl: (s: string): string =>
        `把这个仓库文件夹里的 Benchmark 包导入本 Project 的评估中心：${s}。`,
      localPath: (s: string): string => `导入这个本地路径下的 Benchmark 包：${s}。`,
      reference: (s: string): string => `找到这个 Benchmark，并把它作为包导入：${s}。`,
    },
    /** The fixed tail: the benchmark-design Skill's import procedure when the Agent has it, then the rules for one that does not — the package format, the fetch pinned to a commit, where the copy goes and what it is written with. */
    importPromptTail: (projectId: string): string =>
      [
        "若有 `benchmark-design` 技能，先读 `reference/package.md` 的导入说明。仓库来源先用 `git ls-remote` 将分支或标签固定到 40 位提交号，只获取所选包；本地 zip 先解压到临时目录。",
        '检查包内的 `benchmark_config.toml`（`status = "published"`）及各个 `CASE-*/statement/README.md`、`CASE-*/rubric/README.md`。读完所有文件，拒绝符号链接、可执行文件及无关内容。',
        `在 Project \`${projectId}\` 的 \`<app_data_dir>/benchmarks/<id>/\` 中直接复制清单和各个 \`CASE-*/\`，保留包的 id、版本与题目；不要复制上游的 \`scoreboard.yaml\` 或 \`.jobs/\`。新建 \`scoreboard.yaml\`，内容为 \`evaluations: []\`。`,
        '更新清单的 `[origin]`：仓库来源用 `kind = "git"`，记录 `url`、`ref`（提交号）、`path` 和 `imported_at`；本地来源用 `kind = "zip"` 与导入时间。目标目录已存在时先问我，未经同意不得覆盖；仍在评估的目录不得替换。',
        "核对复制后的清单和题数，报告 id、标题、版本、题数与路径。导入不运行评估。",
      ].join("\n"),
    importOpenChat: "打开新对话",
    importUploadTitle: "上传 zip",
    importUploadDesc: "包含 benchmark_config.toml 和 CASE-*/，可置于同一个顶层目录内。",
    importUploadInfo: "可直接上传评估中心导出的 zip。只导入题目，评估记录从空开始。",
    importUploadAction: "选择 zip 文件",
    importUploading: "上传中…",
    importDoneToast: "Benchmark 已导入",
    importOverwriteTitle: "覆盖已有的 Benchmark",
    importOverwriteBody: (id: string): string =>
      `Benchmark「${id}」已存在。覆盖会替换它的全部文件，已有的评估记录（scoreboard）与运行结果将一并删除，且不可撤销。继续？`,
    importOverwriteAction: "覆盖导入",
    /** The Benchmark page's icon button beside the path's copy button: downloads the package as a zip. */
    exportBenchmark: "导出",
  },

  // Server error code → localized copy (the server's message is hardcoded Chinese; this is only a fallback for unknown codes).
  /** Company mode: the organization switcher and dialogs, and the six organization pages. */
  company: {
    modeCompany: "公司",
    modeDev: "开发",
    workMode: "工作模式",
    /**
     * Company mode is a beta, said in three shapes: the mini tag at the top-right of 「公司」 in
     * the work-mode switch, the tag's own tooltip, and the one sentence shown both under the admin's master switch
     * and as the notice a person gets the first time they enter the mode.
     */
    beta: "内测版",
    betaTitle: "公司模式是内测功能，可能有不稳定的现象",
    betaNotice: "内测功能：可能有不稳定的现象，遇到问题请反馈。",
    /** The organization switcher that replaces the Project switcher in company mode. */
    switcher: "组织",
    noOrganizations: "还没有组织",
    createOrg: "新建组织",
    orgSettings: "组织设置",
    orgInvalid: "配置无效",
    orgPaused: "已暂停",
    /** The switcher's check mark beside the open organization (sr text). */
    switcherCurrent: "当前组织",
    /** `<project> / <org>` in the switcher: the Project half of the label. */
    inProject: (project: string, org: string): string => `${project} / ${org}`,
    /** The empty landing of `/org` when the user has no organization anywhere. */
    landingTitle: "公司模式",
    landingBody:
      "组织是一群员工 Agent 按汇报线协作：一位 CEO、它招募的员工、共享的看板与频道，以及驱动它们的日程。新建一个组织，先和 CEO 谈谈使命。",
    /** The page a stale deep link lands on: the organization it names is gone. */
    orgGoneTitle: "组织不存在",
    orgGoneBody: "它可能已被删除，或者你不再能访问它所属的 Project。",
    backToOrgs: "回到组织列表",
    /** A missing conversation opened in company mode: the way back. */
    backToOverview: "回到组织概览",
    /** Create dialog. */
    createTitle: "新建组织",
    orgId: "组织 id",
    orgIdHint: "2~64 位：小写字母开头，仅小写字母、数字与下划线",
    /** Behind the org id's "?": what the id is beyond its format. */
    orgIdInfo: "组织 id 也是组织的目录名，创建后不可修改；可以点「用 AI 生成」从显示名或使命生成。",
    displayName: "显示名",
    displayNameHint: "留空则使用组织 id",
    mission: "使命",
    missionHint: "一句话说明这个组织存在的目的；CEO 的初始化会话从它开始",
    missionPlaceholder: "例如：为 PenguinHarness 维护文档站，并每周发布一期更新摘要",
    /**
     * The example cards on the empty landing (org-examples.ts holds their order). A card shows
     * the name and the one-line summary; the full mission is what a click fills the dialog with.
     */
    missionExamples: {
      research: {
        name: "科研论文公司",
        summary: "自主跑实验，写出可投顶会的论文",
        mission:
          "新建一个公司帮我做科研，产出可以投稿顶级会议的学术论文。实验按 autoresearch 的方式跑：先固定评测脚本与指标，只改一个文件，每次实验限定时长，结果逐行记入日志，只保留有提升的改动。开始任何实验循环之前，研究员先在群里向我申请资源——机器与 GPU/CPU、并发数、总时长、磁盘与数据、付费 API——批准后在额度内自主运行，要超出就再申请。论文由作者与审稿人两类员工对抗评审：审稿人复现结果、查基线与消融、找测试集泄漏与指标作弊，给出评分与必改项；作者逐条修改或反驳，直到审稿人接受。",
      },
      agentTuning: {
        name: "Agent 优化公司",
        summary: "提升产品 Agent 的准确度与使用体验",
        mission: "新建一个公司帮我优化产品 Agent，提高 Agent 在实际业务中的准确度和产品体验",
      },
      cloudReseller: {
        name: "云服务转售站",
        summary: "收集低价云服务，打包加价转售",
        mission:
          "新建一个公司帮我运营一个类似云服务的网站，收集市面上所有的低价服务，并且加价以后打包出售，目的是帮我赚钱，并且要提高站点的 SEO 和曝光程度",
      },
      mirror: {
        name: "员工数字分身公司",
        summary: "为每位同事建数字分身，代为答疑和传话",
        mission:
          "新建一个公司，作为我们现实公司的镜像：我会把现实公司的组织图告诉 CEO，CEO 为每位现实员工创建一个数字分身；每个分身的工位会话绑定到那位同事的飞书机器人。分身默认只被动接收自己同事的消息，能自己解决的就直接回答，解决不了的转给相关同事的分身、再由对方分身转给真人。CEO 不主动招募、不排日程、不开工单，公司只做传话和自主解决问题。",
      },
    },
    createdOpeningCeo: "组织已创建，正在打开 CEO 的工位会话",
    /** Create and settings dialogs: the model and the shared workspace, both optional. */
    modelField: "模型",
    modelInfo:
      "工位会话与工单会话默认使用的模型；员工在组织图里另有指定时以员工的为准。改动从下一次工作轮起生效。",
    /** The picker offers models only, so the way back to the Project default is its own control. */
    modelClear: "改回 Project 默认",
    /** The stored model is no longer in the Project's model list. */
    modelStale: "这个模型已不在 Project 的模型列表里",
    modelProjectDefault: "Project 默认",
    modelProjectDefaultNamed: (name: string): string => `Project 默认（${name}）`,
    modelsLoadFailed: "模型列表读取失败；仍可按 Project 默认模型创建",
    machineCompanyModeOff:
      "那台机器没有开启公司模式。请先在那台机器的设置里开启，再在它上面创建组织。",
    workspaceField: "公司工作区",
    workspaceInfo:
      "员工共同工作的目录：每位员工的工作区是它的一个子目录（或整个目录），工位会话与工单会话都在其中运行。它可以在 Project 已连接的某台机器上：组织随之在那台机器上运行——Agent 与会话都在那里——但仍属于当前 Project，这里保留它的文件副本。创建之后不能迁移。",
    workspaceEmpty: "组织自己的 workspace/ 目录",
    workspaceClear: "使用组织自己的目录",
    /** CEO budget field (create dialog): the CEO's ceiling is the company's, since everyone reports to it. */
    ceoBudget: "CEO 预算",
    ceoBudgetHint: "每月上限；CEO 的预算就是整家公司的预算",
    /** The create dialog's draft (org-draft.ts): restored on reopen, dropped on create or on demand. */
    draftRestored: "已恢复上次未提交的草稿",
    clearDraft: "清空草稿",
    clearDraftConfirmLabel: "清空",
    clearDraftConfirm: "清空草稿？表单里填写的内容与保存的草稿都会被清掉，无法恢复。",
    creating: "创建中…",
    /** Settings dialog (the switcher's entry). */
    settingsTitle: "组织设置",
    timezone: "时区",
    timezoneHint: "IANA 时区名，如 Asia/Shanghai",
    timezoneInfo: "预算周期（自然月）与频道日志按这个时区划分",
    language: "工作语言",
    languageInfo:
      "组织的工作语言：手册、员工简报、CEO 初始化会话与各工位的输出都用这个语言；创建时按使命的语言自动判断。",
    languages: {
      zh: "中文",
      en: "English",
    },
    approvalMode: "审批模式",
    approvalModeInfo:
      "工位会话与工单会话的工具审批口径。无人值守的运行不会停下来等人拍板，所以这里没有「总是询问」。",
    approvalModes: {
      "allow-all": "全部放行",
      "read-only": "只读",
      "deny-all": "全部拒绝",
    } as Record<string, string>,
    status: "状态",
    statusActive: "运行中",
    statusPaused: "已暂停",
    pause: "暂停组织",
    resume: "恢复组织",
    deleteOrg: "删除组织",
    deleteOrgDesc:
      "把组织移入 Project 的回收目录，默认同时永久删除只受雇于它的 Agent。内置 Agent 与另受雇于其他组织的 Agent 保留。",
    deleteOrgConfirm:
      "组织会从公司模式里消失。组织的文件移入 Project 的回收目录（organizations/.trash），可以手工移回来恢复。随组织删除的 Agent 连同它们的全部对话永久删除，无法恢复。保留的 Agent 仍是 Project 的 Agent，工位与工单的对话也保留，但组织不在了，就没有页面再列出它们；旧 CEO 的 Agent 还在时，这个 id 不能用来新建组织。只是想让组织停下来而不丢任何东西，请改用暂停。",
    /** The confirmation's checkbox; the count is null until the organization's Agents are read. */
    deleteOrgAgents: (count: number | null) =>
      count === null ? "同时删除该公司的 Agent" : `同时删除该公司的 Agent（${count} 个）`,
    deleteOrgWillDelete: (names: string) => `将永久删除：${names}`,
    deleteOrgWillKeep: (names: string) => `保留：${names}`,
    deleteOrgKeptBuiltin: (name: string) => `${name}（内置）`,
    deleteOrgKeptElsewhere: (name: string, orgNames: string) => `${name}（另受雇于 ${orgNames}）`,
    deleteOrgKeptUnknown: (name: string) => `${name}（无法确认任职）`,
    /** Under the checkbox while another organization's chart cannot be read: nobody is deleted then. */
    deleteOrgChartUnreadable: (orgNames: string) =>
      `${orgNames} 的员工树无法读取，无法确认谁只受雇于此；修好之前不会删除任何 Agent。`,
    deleteOrgAgentsLoadFailed:
      "该组织的 Agent 读取失败。请重试；或者只删除组织，它的 Agent 都会保留。",
    /** Appended to the delete's toast: employees kept although the confirmation listed them as going, or never listed them. */
    deleteOrgKeptAfterAll: (names: string) => `；保留了 ${names}（确认之后情况有变）`,
    deleteOrgKeptUnreadableAfterAll: (names: string, orgNames: string) =>
      `；保留了 ${names}，因为另一个组织的员工树无法读取：${orgNames}`,
    /** The delete's answer was lost, but the organization is gone: it was deleted. */
    deletedAnswerLost: (orgId: string) => `组织 ${orgId} 已删除，但没有收到应答；列表已重新读取`,
    deleteOrgTypeId: (orgId: string) => `输入 ${orgId} 以确认`,
    deleted: (orgId: string) => `组织 ${orgId} 已删除`,
    deletedWithAgents: (orgId: string, count: number) =>
      `组织 ${orgId} 已删除，连同 ${count} 个 Agent`,
    deleteOrgAgentsFailed: (orgId: string, names: string) =>
      `组织 ${orgId} 已删除，但这些 Agent 未能删除：${names}`,
    pauseInfo:
      "暂停后所有自动触发停止——日程不再到点、@ 不再送达员工；你仍可以打开任意工位会话直接对话。暂停不会删除任何东西：它的对话、员工与工单始终可以回去看。",
    settingsLoadFailed: "组织设置读取失败",
    /** Employee state dot, and the CEO mark. */
    employeeStates: {
      running: "运行中",
      idle: "在岗",
      paused: "预算暂停",
    } as Record<string, string>,
    ceo: "CEO",
    reportsTo: (name: string): string => `汇报给 ${name}`,
    openDesk: "打开工位会话",
    openingDesk: "正在打开工位会话…",
    /** Principals as the chat and tickets name them. */
    principalSystem: "系统",
    principalAll: "所有人",
    /** A data path in a ticket drawn as a capsule: the hover names the whole path, a click copies it. */
    pathCapsule: {
      hint: (path: string): string => `${path}\n点击复制完整路径`,
      copy: (path: string): string => `复制路径 ${path}`,
    },
    /** Spend against a budget, and the unbounded case. */
    spendOfBudget: (spend: string, budget: string): string => `${spend} / ${budget}`,
    noBudget: "不限",
    /**
     * A budget is a monthly cap the server keeps in USD. A budget box speaks the currency the
     * reader picked, so the unit rides after the box, and a box in CNY says under itself what
     * it will actually store.
     */
    budgetUnit: (symbol: string): string => `${symbol} / 月`,
    budgetStoredAs: (amount: string): string => `存为 ${amount} / 月`,
    /** The 工位 group under the company sidebar's channel list: one row per employee. */
    sessionList: {
      desks: (n: number): string => `工位（${n}）`,
      deskOf: (name: string): string => `${name} 的工位`,
      running: "运行中",
      noEmployees: "这个组织还没有员工",
      untitledSession: "未命名会话",
      loadFailed: "员工列表加载失败",
      /** The group below the desks listing the ticket sessions opened from a ticket, each kept until removed. */
      temporary: (n: number): string => `临时（${n}）`,
      /** A Temporary entry's name on the collapsed rail, where no group header says where it belongs. */
      temporaryEntry: (title: string): string => `临时 · ${title}`,
      closeTemporary: "从「临时」中移除",
      /** The Temporary group header's action: removes every entry at once; the sessions themselves are kept. */
      closeAllTemporary: "全部关闭",
      /** A desk row whose employee's Agent was deleted: dimmed, never opened. */
      agentMissing: "Agent 已删除，无法打开工位",
    },
    overview: {
      title: "概览",
      info: "组织的全局一页：员工、看板、今日日程与本周期预算，以及需要你拍板的事。每块角上有一个按钮，点它进对应页面。",
      employees: "员工",
      onDesk: "在岗",
      running: "运行中",
      paused: "预算暂停",
      board: "看板",
      blocked: "被阻塞",
      today: "今日日程",
      todayEmpty: "今天没有日程",
      spend: "本周期支出",
      reviewTickets: "审核中的工单",
      alerts: "告警",
      alertsEmpty: "本周期没有预算告警",
      /** A fresh organization: point the user at the CEO. */
      firstStep: "组织刚建立：先打开 CEO 的工位会话，确认使命、招募员工并安排日程。",
      /** The hero: who made it, how big it is, which period the spend counts. */
      createdBy: (user: string): string => `由 ${user} 创建`,
      employeesCount: (n: number): string => `${n} 位员工`,
      period: (period: string): string => `${period} 周期`,
      openCeoDesk: "打开 CEO 工位",
      refreshFailed: "刷新失败，显示的是上次读取的数据",
      /** The hero's mission, clamped to one line until the toggle opens it. */
      mission: "使命",
      expand: "展开",
      collapse: "收起",
      /** The KPI strip. */
      openTickets: "未完结工单",
      boardTotal: (n: number): string => `共 ${n} 张`,
      todayCount: (n: number): string => `${n} 项`,
      upcoming: "待触发",
      failed: "未按时",
      budgetLeft: (amount: string): string => `剩余 ${amount}`,
      overBudget: (amount: string): string => `超支 ${amount}`,
      /** The corner button of a KPI cell and of the hero's spend block: where it jumps to. */
      openChart: "打开组织图",
      openBoard: "打开工单看板",
      openCalendar: "打开日历",
      openFinance: "打开财务",
      /** The counts under the board bar: each opens the board filtered to the column it counts. */
      openColumn: (column: string): string => `查看「${column}」的工单`,
      /** The three first steps of a new organization (replaces the empty sections). */
      firstStepsTitle: "三步上手",
      firstStepsInfo:
        "组织刚建立时的引导：和 CEO 谈使命、招募员工、安排日程。招到第一位员工或开出第一张工单后，这里换成日常仪表盘。",
      stepCeoTitle: "和 CEO 谈使命",
      stepCeoBody: "打开 CEO 的工位会话，确认使命，让它提出组织结构与首批工单。",
      stepHireTitle: "招募员工",
      stepHireBody: "在组织图里为 CEO 招募下属：选已有 Agent 或新建一个，给头衔与预算。",
      stepScheduleTitle: "安排日程",
      stepScheduleBody: "在日历里为员工安排巡检：到点即向它的工位会话发送提示词。",
      stepDone: "已完成",
      goToChart: "去组织图",
      goToCalendar: "去日历",
      /** The inbox: what names the reader, what is stuck and what has landed, newest first. */
      inbox: "收件箱",
      inboxInfo:
        "按时间倒序列出组织要对你说的三件事：全员频道里 @我（或 @所有人）的消息、被阻塞的工单、本周期已完成的工单。其余的去频道与看板本身看。",
      inboxEmpty: "收件箱是空的",
      /** The filter chips over the rows, each with its own count. */
      inboxFilters: { all: "全部", mention: "@我", blocked: "阻塞", done: "已完成" },
      /** The chip that leads a row, naming what the row is. */
      inboxCategories: { mention: "@我", blocked: "阻塞", done: "已完成" },
      /** Today's timeline. */
      timelineMore: (n: number): string => `还有 ${n} 项，打开日历查看`,
    },
    calendarOutcomes: {
      fired: "已触发",
      queued: "排队",
      paused: "已暂停",
      missed: "已错过",
      error: "出错",
    } as Record<string, string>,
    chart: {
      title: "组织图",
      info: "员工树即汇报线：CEO 为根，每个节点是一位员工 Agent。节点右上角的菜单里是「打开工位会话」和人事操作，每一项人事操作都会改写组织图文件。画布可滚轮缩放、拖拽平移；点右上角的百分比回到适应窗口。",
      empty: "组织图为空",
      nodeMenu: "员工操作",
      hire: "招募下属",
      setBudget: "设预算",
      changeReportsTo: "调整汇报线",
      nameAndAvatar: "名字与头像",
      profileTitle: (name: string) => `名字与头像——${name}`,
      employeeName: "名字",
      employeeNameHint: (agentId: string) =>
        `大家在这个组织里怎么称呼这位员工，可以是中文；和 id（${agentId}）一样可以用在 @ 后面。两位员工同名时，会各自带上 id 作备注。留空则用 Agent 自己的名字。`,
      employeeNameHireHint:
        "大家在这个组织里怎么称呼这位员工，可以是中文；和 id 一样可以用在 @ 后面。留空则用 Agent 自己的名字。",
      renewDesk: "换工位",
      leave: "离任",
      ceoCannotLeave: "CEO 不能离任",
      setThinkingLevel: "设思考等级",
      /** An entry whose Agent no longer exists: the card's flag, and the chart's notice when it is the CEO. */
      agentMissing: "Agent 已删除",
      ceoMissing: (ceoId: string): string =>
        `CEO 的 Agent 已删除，组织无法运行：重新创建 id 为 ${ceoId} 的 Agent 即可恢复。`,
      invalidEntry: "该条目无效",
      workspaceTail: "工作区",
      /** Hire dialog. */
      hireTitle: (manager: string): string => `为 ${manager} 招募下属`,
      hireSource: "来源",
      hireExisting: "选择已有 Agent",
      hireNew: "新建 Agent",
      agent: "Agent",
      pickAgent: "选择 Agent…",
      noAgentsLeft: "本 Project 没有可招募的 Agent",
      agentId: "Agent id",
      agentIdHint: "2~64 位：小写字母开头，仅小写字母、数字与下划线",
      agentName: "名称",
      agentNameHint: "留空则使用 Agent id",
      agentDescription: "描述",
      plugins: "插件",
      pluginsHint: "缺省安装 agent-company（组织流程）与 agent-development（开发技能）",
      pluginsPlaceholder: "未选择插件",
      pluginsPicked: (n: number): string => `已选 ${n} 个插件`,
      pluginsEmpty: "插件库暂无可安装的插件",
      employeeTitle: "头衔",
      employeeTitlePlaceholder: "例如：文档工程师",
      duties: "职责",
      dutiesHint: "写进组织图，员工每次工作轮都会读到",
      workspace: "工作区",
      workspaceHint: "公共工作区下的子目录（`.` 为整个公共工作区），或一个已存在的绝对路径",
      budget: "月预算",
      budgetHint: "每月上限，留空为不限；口径是本人加全部下属的累计支出",
      /** The confirmation a new Agent's picked plugin with a stdio MCP server asks for before the hire: the question; the commands follow it. */
      hireStdioQuestion: (name: string): string => `招募 ${name}？`,
      hired: (name: string): string => `已招募 ${name}`,
      /** Budget / reporting line / desk renewal / leave dialogs. */
      budgetTitle: (name: string): string => `设置 ${name} 的预算`,
      reportsToTitle: (name: string): string => `调整 ${name} 的汇报线`,
      reportsToCycle: "不能汇报给自己或自己的下属",
      renewDeskTitle: (name: string): string => `为 ${name} 换工位`,
      renewDeskExplain: "换工位会开一个新的工位会话并重置上下文；改了工作区就写入员工树。",
      workspaceInvalid: "工作区无效：需要是公共工作区下的子目录，或一个已存在的绝对路径。",
      renewed: "已换到新的工位会话",
      leaveConfirm: (name: string): string =>
        `让 ${name} 离任？它会移出组织图，其下属改为汇报给它的上级；Agent 本身与所有会话保留。`,
      left: (name: string): string => `${name} 已离任`,
      saved: "组织图已更新",
      /** The page: the canvas and its zoom control, the legend, counts, a failed refresh, the detached row. */
      canvas: "组织图画布",
      zoom: "缩放",
      zoomIn: "放大",
      zoomOut: "缩小",
      zoomFit: "适应窗口",
      legend: "运行态图例",
      employeeCount: (n: number): string => `${n} 位员工`,
      spend: "本周期支出",
      refreshFailed: (error: string): string => `刷新失败：${error}`,
      detached: "上级不在组织图中",
      detachedNotice: (n: number): string =>
        `${n} 位员工的汇报线接不到 CEO：上级已离开组织，或汇报线成环。用「调整汇报线」把它们接回员工树。`,
      /** Hire and edit dialogs: the two sections, the current value, and the field hints. */
      hireAgentSection: "Agent",
      hirePositionSection: "职位",
      agentHint: "只列出本 Project 中尚未加入组织的 Agent",
      clearBudget: "设为不限",
      currentValue: (value: string): string => `当前：${value}`,
      manager: "上级",
      reportsToHint: "只列出不在其下属范围内的员工；其下属随之一起移动",
      /** The thinking-level edit: it writes the employee's Agent config, the place a desk reads it from. */
      thinkingLevelTitle: (name: string): string => `设置 ${name} 的思考等级`,
      thinkingLevelInfo:
        "写入该员工 Agent 的配置，与开发模式里这个 Agent 的设置是同一处。工位会话自下一个模型上下文起使用它，新开的工单会话直接使用；在工位会话里选的思考等级只固定那一个会话。",
      /** No level of the Agent's own: the Project default applies, and this is what it resolves to. */
      thinkingLevelDefault: (level: string): string => `Project 默认（${level}）`,
      thinkingLevelPinned: (level: string): string =>
        `当前工位会话已单独固定为「${level}」，此设置自下次换工位起对工位生效。`,
    },
    calendar: {
      title: "日历",
      info: "全员日程项的月 / 周 / 日视图。每条日程属于一位员工，到点即向它的工位会话发送提示词；颜色按员工区分，已过去的实例标出触发结果。日程驱动员工的工位会话按时巡检看板、推进工单，点右上角「新建日程」为某位员工安排一条。",
      month: "月",
      week: "周",
      day: "日",
      today: "今天",
      prev: "上一段",
      next: "下一段",
      allEmployees: "全部员工",
      filterEmployee: "按员工筛选",
      create: "新建日程",
      createTitle: "新建日程",
      editTitle: (name: string): string => `编辑日程「${name}」`,
      employee: "员工",
      name: "名称",
      nameHint: "即文件名（不含 .toml），创建后不可改",
      prompt: "提示词",
      enabled: "启用",
      startAt: "开始时间",
      endAt: "结束时间",
      period: "周期",
      periodHint: "30m / 12h / 7d，留空为一次性；最短 5m",
      delete: "删除日程",
      deleteConfirm: (name: string): string => `确认删除日程「${name}」？`,
      outcome: "结果",
      lastFired: "最近触发",
      nextFire: "下次触发",
      past: "已过去",
      pausedNote: "已暂停：到点跳过，不触发",
      disabledNote: "已停用",
      invalidFiles: "解析失败的日程文件",
      empty: "还没有日程",
      emptyHint:
        "日程驱动员工的工位会话按时巡检看板、推进工单，点右上角「新建日程」为某位员工安排一条。",
      moreEvents: (n: number): string => `还有 ${n} 项`,
      /** The month cell's "+N more" is a button: its accessible name, and the day panel it opens. */
      moreEventsExpand: (n: number): string => `还有 ${n} 项，展开`,
      openDay: "查看当天",
      weekdays: ["周一", "周二", "周三", "周四", "周五", "周六", "周日"] as readonly string[],
      allDay: "全天",
      promptHint: "写下你希望员工在这一刻做的巡检，例如：检查看板、推进自己的工单、在频道汇报",
      monthTitle: (year: number, month: number): string => `${year} 年 ${month} 月`,
      /** How an event recurs, for the legend: the period read as a cadence with the time of day. */
      cadence: {
        once: "一次性",
        minutes: (n: number): string => `每 ${n} 分钟`,
        hours: (n: number): string => `每 ${n} 小时`,
        daily: (time: string): string => `每天 ${time}`,
        days: (n: number, time: string): string => `每 ${n} 天 ${time}`,
        weekly: (time: string): string => `每周 ${time}`,
        weeks: (n: number, time: string): string => `每 ${n} 周 ${time}`,
        invalid: "周期无效",
      },
      legendEmpty: "还没有日程",
      legendFilter: (name: string): string => `只看 ${name} 的日程`,
      createAt: (label: string): string => `在 ${label} 新建日程`,
      loadFailed: (error: string): string => `日历加载失败：${error}`,
      /** The "×" that puts the empty-calendar note away for good (the same sentence stays in the page's "?"). */
      dismissHint: "知道了",
      /** Behind the start time's "?": why two employees should not share one minute. */
      staggerHint:
        "错峰安排：给每位员工各自的时刻，不要让多位员工在同一分钟触发，避免争抢预算与工单。",
      /** Heads the advisory lines a calendar write answers with (the lines themselves come from the server, in English). */
      warningsPrefix: "排班提醒",
    },
    tickets: {
      title: "工单",
      info: "五列看板即工单的生命周期：提议 → 进行中 → 审核中 → 已完成 / 已拒绝。点卡片在原地弹出详情窗口，把卡片拖到另一列即可移列（触屏上先长按卡片再拖）；被阻塞的工单留在原列并带角标。工单是组织的工作单位：点右上角「新建工单」建一张并指定负责人，它的工位会话会为这张工单发起工单会话。",
      columns: {
        proposed: "提议",
        in_progress: "进行中",
        review: "审核中",
        done: "已完成",
        rejected: "已拒绝",
      } as Record<string, string>,
      blockedOnly: "只看被阻塞",
      create: "新建工单",
      createTitle: "新建工单",
      empty: "还没有工单",
      emptyHint:
        "工单是组织的工作单位：点右上角「新建工单」建一张并指定负责人，它的工位会话会为这张工单发起工单会话。",
      /** The "×" that puts the empty-board note away for good (the same sentence stays in the page's "?"). */
      dismissHint: "知道了",
      columnEmpty: "空",
      ticketTitle: "标题",
      goal: "目标",
      goalHint: "要达成什么，一段话即可",
      acceptance: "验收标准",
      acceptanceHint: "怎样算完成；审核时逐条核对",
      result: "结果",
      owner: "负责人",
      noOwner: "未指定",
      /** The create dialog's default owner: whoever is filing the ticket. */
      ownerSelf: "自己",
      parent: "父工单",
      noParent: "无",
      notify: "通知人",
      notifyHint: "逗号分隔的主体，如 agent:ceo, user:alice",
      notifyInfo: "工单状态变化时通知这些主体",
      priority: "优先级",
      due: "截止",
      noDue: "无",
      blocked: "被阻塞",
      blockedReason: "阻塞原因",
      blockedBy: "等谁",
      blockedTooltip: (reason: string, by: string): string => `被阻塞：${reason}（等 ${by}）`,
      unblock: "解除阻塞",
      unblockConfirm: (title: string): string => `解除「${title}」的阻塞？`,
      block: "标记阻塞",
      blockTitle: "标记阻塞",
      blockReasonHint: "一句话说明卡在哪里",
      blockByHint: "等哪张工单或哪位主体",
      sessions: "关联工单会话",
      sessionsCount: (n: number): string => `${n} 个会话`,
      progress: "进度",
      progressEmpty: "还没有进度记录",
      addProgress: "追加进度",
      progressPlaceholder: "一句话记下进展…",
      children: "子工单",
      childrenEmpty: "没有子工单",
      cost: "本单成本",
      rolledUpCost: "总成本",
      /** The card's muted parent line; the drawer names the parent in a labelled field instead. */
      parentLine: (title: string): string => `父工单：${title}`,
      moveTitle: "移动工单",
      moveConfirm: (title: string, column: string): string => `将「${title}」移到「${column}」？`,
      rejectReason: "拒绝理由",
      rejectReasonHint: "一句话说明为什么拒绝，记入工单的结果",
      moved: "工单已移动",
      invalid: "该工单无效：状态与所在列不符，或 id 重复",
      invalidFiles: "无法解析的工单文件",
      edit: "编辑字段",
      saved: "工单已保存",
      created: "工单已创建",
      detail: "工单详情",
      /** Header control of the detail dialog: back to the ticket this one was opened from (a parent, a child). */
      back: "返回",
      dragHint: "拖到另一列即可移动",
      searchPlaceholder: "搜索标题或 id",
      searchNoMatch: "没有匹配的工单",
      dropHere: "拖到这里",
      overdue: "已逾期",
      summary: "基本信息",
      history: "操作历史",
      historyEmpty: "还没有操作记录",
      /** The frontmatter's history actions; a history line names one and nothing else. */
      historyActions: {
        created: "创建",
        assigned: "指派给",
        moved: "移到",
        blocked: "阻塞",
        unblocked: "解除阻塞",
        progress: "写进展",
        session_started: "发起会话",
        session_attached: "挂接会话",
        edited: "编辑",
      } as Record<string, string>,
      slug: "id 短名",
      slugHint: "小写英文单词用连字符连接，如 marketplace-site；不能有数字，留空则由标题生成",
      slugInvalid: "只能用小写英文单词，以连字符连接，不能有数字",
      noGoal: "还没有写目标",
      noAcceptance: "还没有写验收标准",
      noResult: "还没有结果",
      moveTo: "移到…",
      move: "移动",
      copyId: "复制工单 id",
      invalidTickets: "无效的工单",
      loadFailed: (error: string): string => `看板加载失败：${error}`,
    },
    finance: {
      title: "财务",
      info: "预算按员工设置，口径是本人加全部下属的累计支出；周期为自然月（组织时区）。达到 80% 告警，达到 100% 暂停该员工的自动触发。",
      period: "周期",
      thisPeriod: "本周期",
      prevPeriod: "上周期",
      total: "合计",
      unpriced: "* 部分用量使用了未配置价格的模型，成本为下限",
      budget: "预算",
      editBudget: "编辑预算",
      budgetPlaceholder: "不限",
      clearBudget: "清空",
      budgetSaved: "预算已更新",
      own: "本人支出",
      cumulative: "累计支出",
      /** The spend tree reads cumulative against budget in one column; own spend rides in the row tooltip. */
      cumulativeBudget: "累计成本 / 预算",
      ratio: "占比",
      warned: "已告警",
      paused: "已暂停",
      spendTree: "支出树",
      spendTreeInfo: "沿汇报线展开：累计支出包含全部下属，预算与占比按同一口径。",
      ticketsTable: "工单支出",
      ticketsInfo: "每张工单的贡献会话成本；总成本沿父工单累加。挂到多张工单的会话按份数分摊。",
      ticketsEmpty: "本周期没有工单支出",
      rolledUp: "总成本",
      /** The ledger's fold: child tickets are hidden until the parent's chevron opens them. */
      expandChildren: "展开子工单",
      collapseChildren: "收起子工单",
      childCount: (n: number): string => `${n} 张子工单`,
      trend: "趋势",
      alerts: "告警与暂停",
      alertsEmpty: "本周期没有告警",
      alertWarned: (name: string, at: string): string => `${name} 于 ${at} 达到预算 80%`,
      alertPaused: (name: string, at: string): string =>
        `${name} 于 ${at} 达到预算上限，已暂停自动触发`,
      alertsHint: "解除方式：调高该员工的预算，或清空预算；下一次巡检自动恢复。",
      /** The KPI row under the title. */
      kpiTotal: "合计支出",
      orgBudget: "组织预算（CEO）",
      kpiEmployees: "员工",
      budgetsSet: (n: number): string => `${n} 人设了预算`,
      thresholds: "达到 80% 告警，达到 100% 暂停",
      kpiAlerts: "告警",
      alertsSummary: (warned: number, paused: number): string => `${warned} 告警 · ${paused} 暂停`,
      /** Column header explanations, and the tree's root mark. */
      cumulativeInfo: "本人加全部下属的支出之和；预算与占比按这个口径。",
      rolledUpInfo: "本工单与子工单的成本之和。",
      root: "根",
      /** The inline budget editor. */
      budgetEmptyHint: "留空为不限",
      saveBudget: "保存预算",
      cancelEdit: "取消",
      editBudgetOf: (name: string): string => `编辑 ${name} 的预算`,
      /** The trend section. */
      trendInfo: "组织全部会话每天的成本合计，按组织时区分日；只画有支出的日子。",
      trendEmpty: "本周期还没有支出记录",
      /** The alert list. */
      alertsInfo:
        "每次巡检核对累计支出与预算：达到 80% 记一次告警，达到 100% 暂停该员工及其下属的自动触发；解除后自动恢复。",
      pausedGroup: "已暂停自动触发",
      warnedGroup: "已告警",
      warnedAt: (at: string): string => `${at} 达到 80%`,
      pausedAt: (at: string): string => `${at} 达到 100%`,
      /** A refetch failed while the last good data is still on screen. */
      refreshFailed: "刷新失败，显示的是上次加载的数据",
    },
    /**
     * Channels — company mode's home surface. The sidebar lists them where development mode
     * lists conversations; the channel view holds the header, the message stream and the
     * composer. The all-hands channel's stored name is never shown: `allHands` is its label
     * everywhere.
     */
    /**
     * The roadmaps a plugin keeps (company-roadmaps): the sidebar's ROADMAPS section below the
     * channels, and the roadmap column beside a roadmap's room on the channel page. Present only
     * while the plugin contributes its page.
     */
    activity: {
      title: "Activity",
      open: "Activity",
      openTitle: "本组织每一次 Action 的运行",
      info: "提案与 roadmap 上的每一项写操作都是一个 Action，每次运行都列在这里——谁、对什么、经哪个入口执行、结局如何，被拒绝的尝试也在内。按时间倒序。",
      subject: "对象",
      by: "执行者",
      key: "Action",
      apply: "筛选",
      clear: "清除",
      loadMore: "加载更多",
      empty: "还没有运行记录。",
      loadFailed: "Activity 读取失败",
      outcome: {
        running: "运行中",
        succeeded: "成功",
        refused: "被拒绝",
        failed: "失败",
        aborted: "已中止",
        abandoned: "已放弃",
      },
      via: { web: "经 Web", cli: "经 CLI", session: "经会话", api: "经 API", notify: "作为通知" },
      hookErrors: (errors: string) => `after 挂钩或通知失败：${errors}`,
    },
    roadmaps: {
      listTitle: "路线图",
      /** The fold under the five most recent, read as "更多 (n)" like the channel list's "已归档 (n)". */
      moreGroup: "更多",
      all: "全部路线图",
      open: "开一份路线图",
      none: "还没有路线图。",
      loadFailed: "路线图加载失败",
      /** A row's context menu (right-click, press-and-hold, Shift+F10): copies the roadmap's number as `#n`. */
      copyId: "复制路线图 ID",
      panelTitle: (n: number) => `路线图 #${n}`,
      hidePanel: "回到讨论",
      /** The room's column (roadmap-detail.tsx). */
      detailLoadFailed: "路线图读取失败",
      status: {
        awaiting_room: "等待讨论室",
        discussing: "讨论中",
        established: "已确立",
      } as Record<string, string>,
      moderator: "主持",
      proposals: "提案",
      roadmapItems: "子路线图",
      showFinished: (n: number): string => `显示 ${n} 份已合入或已拒绝`,
      hideFinished: (n: number): string => `隐藏 ${n} 份已合入或已拒绝`,
      finishedToggleTitle: "已合入和已拒绝的提案已经结束；显示时仍在原来的位置",
      noItems: "还没有条目。",
      stage: { draft: "草稿", brief: "仅 brief", delegated: "已委派" },
      childRoadmap: (n: number) => `路线图 #${n}`,
      statusUnknown: "状态未知",
      statusUnknownHint: "提案列表还没读到这份提案；读到后这里显示它的状态。",
      openProposal: "打开提案",
      approvals: "批准",
      waiting: "待批准",
      approve: "批准",
      approveFailed: "批准失败",
      approveHint:
        "提案条目在集齐批准（缺省为主持人一份、其他成员一份）之前只是一段 brief；最后一份批准建出提案。",
    },
    channels: {
      /** The sidebar's list, its groups and the dialog above it. */
      listTitle: "频道",
      /** The phone drawer's hamburger, which opens the channel list (development mode names it S.chat.sessionList). */
      drawerLabel: "频道列表",
      allHands: "全员频道",
      mine: "我的频道",
      others: "其他频道",
      archivedGroup: "已归档",
      newChannel: "新建频道",
      noChannels: "还没有频道",
      loadFailed: "频道列表加载失败",
      join: "加入",
      joining: "加入中…",
      joined: "已加入频道",
      joinTitle: "加入频道",
      joinConfirm: "加入后你会收到这个频道里 @你 的消息，也能在这里发言。",
      /** A row's badges, and the sentence they lend to its accessible name. */
      mentionChip: "@我",
      badgeUnread: (n: number): string => `${n} 条未读`,
      badgeMentions: (n: number): string => `${n} 条 @我`,
      /** The channel header and what its controls do. */
      streamLabel: (name: string): string => `「${name}」的消息`,
      purpose: "主题",
      purposeEmpty: "还没有写主题",
      memberCount: (n: number): string => `${n} 人`,
      memberList: "频道成员",
      invite: "邀请",
      inviteTitle: "邀请到频道",
      inviteSearch: "搜索员工或成员",
      inviteEmpty: "没有可邀请的人了",
      invited: (name: string): string => `已邀请 ${name}`,
      leave: "离开",
      leaveTitle: "离开频道",
      leaveConfirm: (name: string): string =>
        `确认离开「${name}」？你仍然可以阅读，但不会再收到 @，也不能发言，直到重新加入。`,
      left: "已离开频道",
      channelMenu: "频道操作",
      rename: "重命名",
      renameTitle: "重命名频道",
      editPurpose: "改主题",
      purposeTitle: "修改频道主题",
      /** The member popover's per-row toggle (the channel's default recipients), and the "?" line naming them. */
      alwaysNotify: "总是通知",
      alwaysNotifyHint: "没有 @ 的消息也视同 @ 了这位成员：员工的工位会被触发，人会在「@我」里看到",
      notifyLine: (names: string): string => `没有 @ 的消息默认送给：${names}`,
      archive: "归档",
      unarchive: "取消归档",
      archiveTitle: "归档频道",
      archiveConfirm: (name: string): string =>
        `确认归档「${name}」？归档后频道只读，并折叠进「已归档」，随时可以取消归档。`,
      archived: "频道已归档",
      unarchived: "已取消归档",
      archivedNotice: "这个频道已归档，只读。取消归档后才能继续发言。",
      notMemberNotice: "你还不是这个频道的成员。加入后才能发言。",
      channelLoadFailed: "频道加载失败",
      /** The "?" beside the channel name, in its two kinds. */
      allHandsInfo:
        "全员频道随组织一起创建：组织里的每个人都在这里——每位员工、每位 Project 成员，你也在这里看——谁也不能退出，也不能归档；预算告警等系统通知都发在这里。",
      channelInfo:
        "受邀频道：员工只能由成员邀请进来，@ 也只在频道成员之间送达；人可以自行加入，并且可以阅读任何频道。",
      /** Why the all-hands channel's menu has no archive row; what that channel IS stays in the "?" above. */
      allHandsNoArchive: "全员频道不可归档",
      /** The new-channel dialog. */
      createTitle: "新建频道",
      creating: "创建中…",
      created: "频道已创建",
      idField: "频道 id",
      idHint: "2–64 个字符：小写字母开头，仅小写字母、数字和下划线",
      idReserved: "default_channel 留给全员频道",
      idTaken: "这个 id 已经被占用",
      nameField: "显示名",
      nameHint: "留空则用 id",
      purposeHint: "一句话说明这个频道是做什么的",
      /** The message stream. */
      empty: "还没有消息",
      emptyHint:
        "只有 @ 才会打扰员工：@某位员工 送进它的工位会话，@all 送给频道里所有成员；不带 @ 的消息只是留言。",
      placeholder: "输入消息，Enter 发送，Shift+Enter 换行，@ 提及成员",
      send: "发送",
      you: "你",
      mentionAll: "所有人",
      mentionAllDesc: "频道全部成员",
      employees: "员工",
      members: "成员",
      earlierDays: "更早的记录",
      ticketRef: (id: string): string => `工单 ${id}`,
      sessionRef: "查看会话",
      replyTo: "回复",
      /** The ref chips' tooltips: what the chip's own text does not say — where it lands. */
      openTicketRef: "查看工单",
      replyToJump: "跳到被回复的消息",
      hop: (n: number): string => `自动接力 · 第 ${n} 跳`,
      /** The chip's tooltip, and the one line about hops the channel header's "?" carries. */
      hopInfo:
        "这条消息由员工的工作轮自动发出，是一条 @ 连锁的第 N 跳：人或日程发起的消息是第 0 跳，员工被 @ 后在工作轮里的回复是第 1 跳（不标），再被 @ 的员工回复是第 2 跳……到达组织设置的连锁上限（缺省 3）后 @ 只记录、不再触发任何人，避免两个员工互相 @ 到天亮。",
      hopSummary:
        "被 @ 的员工在回复里再 @ 别人，就是一条 @ 连锁：从第 2 跳起消息会标出「自动接力 · 第 N 跳」，到达组织的连锁上限（缺省 3）后 @ 只记录、不再触发任何人。",
      /** Day separators, paging and the read cursor in the stream. */
      today: "今天",
      yesterday: "昨天",
      noEarlier: "没有更早的记录",
      unreadDivider: "以下为未读",
      newMessages: (n: number): string => `${n} 条新消息`,
      /** The composer's @ autocomplete. */
      mentionPanel: "提及",
      mentionsYou: "提到了你",
      /** Accessible name of a system banner and of a message's per-line time. */
      systemMessage: "系统消息",
      sentAt: (time: string): string => `发送于 ${time}`,
      /**
       * The system lines, one sentence per kind the server records (features/company/channel-notices.ts).
       * Principals arrive already resolved to display names; a period is `yyyy-mm` and the money
       * figures are the server's own, in USD.
       */
      notices: {
        employee_joined: (agent: string, title: string, manager: string): string =>
          `${agent} 以「${title}」身份加入，汇报给 ${manager}。`,
        employee_left: (agent: string, manager: string): string =>
          `${agent} 已离开组织，其下属改为汇报给 ${manager}。`,
        channel_created: (by: string): string => `${by} 创建了这个频道。`,
        channel_archived: (by: string): string => `${by} 归档了这个频道。`,
        channel_unarchived: (by: string): string => `${by} 取消了这个频道的归档。`,
        channel_joined: (principal: string): string => `${principal} 加入了频道。`,
        channel_invited: (by: string, principal: string): string =>
          `${by} 邀请 ${principal} 加入了频道。`,
        channel_left: (principal: string): string => `${principal} 离开了频道。`,
        channel_removed: (by: string, principal: string): string =>
          `${by} 把 ${principal} 移出了频道。`,
        budget_warned: (
          agent: string,
          percent: string,
          period: string,
          cost: string,
          budget: string,
        ): string =>
          `预算提醒：${agent} 已用掉 ${period} 预算的 ${percent}%（${cost} / ${budget} USD）。`,
        budget_paused: (
          agent: string,
          percent: string,
          period: string,
          cost: string,
          budget: string,
        ): string =>
          `预算暂停：${agent} 已达到 ${period} 预算的 ${percent}%（${cost} / ${budget} USD）。它与下属的日历已暂停，直到下个月或调高预算；@ 提及和直接对话仍然可用。`,
        ticket_blocked: (ticket: string, title: string): string =>
          `工单 ${ticket}（${title}）被阻塞了。`,
        ticket_done: (ticket: string, title: string): string =>
          `工单 ${ticket}（${title}）已完成。`,
        ticket_rejected: (ticket: string, title: string): string =>
          `工单 ${ticket}（${title}）已被拒绝。`,
      },
    },
    /** The handbook page: the knowledge base directory, its index and its documents. */
    handbook: {
      /** The page could not read the handbook's listing (which names its directory). */
      loadFailed: "手册加载失败",
    },
    /** The proposals page (the company-proposals plugin): the queue, one proposal's detail, its comments and the actions on it. */
    proposals: {
      title: "提案",
      info: "一份提案是一件改动的说明：拟改的接口、改法、目的与一个测试例，由员工来写并同时实施，PR 挂在关联材料里。选中正文里的一段文字即可评论，再点「请求整改」一次发给作者；认可即请求合并。链接写作 proposal:<编号>。",
      newProposal: "新建提案",
      newTitle: "新建提案",
      author: "作者",
      authorHint: "写这份提案的员工；你的委托会直接送到它的工位",
      brief: "委托",
      briefHint: "要改什么、为什么，一两句即可",
      titleField: "标题",
      titleHint: "作者写提案时定",
      created: (n: number): string => `提案 #${n} 已创建`,
      queue: "队列",
      search: "搜索提案",
      searchPlaceholder: "搜索：is:open author:… roadmap:… 关键词",
      /** The filter chips under the search box: lifecycle states, all, and the unread toggle. */
      chip: {
        group: "按状态筛选",
        open: "进行中",
        ready: "就绪",
        approved: "已认可",
        merged: "已合并",
        rejected: "已拒绝",
        all: "全部",
        unread: "有未读",
      },
      noMatch: (q: string): string => `没有匹配「${q}」的提案`,
      showAll: "显示全部",
      queueEmpty: "还没有提案",
      queueEmptyHint:
        "点右上角「新建提案」，把一件改动委托给一名员工：它写提案，另一名员工同时实施。",
      dismissHint: "知道了",
      notFound: "提案不存在",
      pickOne: "从队列选一份提案",
      backToQueue: "返回提案列表",
      updated: "更新于",
      loadFailed: "提案加载失败",
      unreadBadge: (n: number): string => `${n} 条未读`,
      unreadNote: (n: number): string => `${n} 条未读事件`,
      status: {
        drafting: "起草中",
        ready: "已就绪",
        approved: "已认可",
        merged: "已合并",
        rejected: "已拒绝",
      } as Record<string, string>,
      revision: (n: number): string => `第 ${n} 修订`,
      /** The panel above the body while an older approval stands: what changed since it. */
      diff: {
        title: (approved: number, head: number): string =>
          `自认可的第 ${approved} 修订以来已修订（→ 第 ${head} 修订）`,
        approvedBy: (who: string, when: string): string => `${who} 认可于 ${when}`,
        hint: "认可只覆盖一个修订：作者又发了新修订，需要重新认可。",
        view: { label: "显示方式", changes: "改动", latest: "最新" },
        sectionAdded: "新增",
        sectionRemoved: "已删去",
        addedLabel: "新增",
        removedLabel: "已删去",
        changedLabel: "有改动",
        loadFailed: "读取认可的修订失败",
      },
      /** Under a proposal's title: the roadmaps whose items lead to it. */
      roadmaps: {
        label: "路线图",
        roadmap: (n: number, name: string): string => `路线图 #${n} «${name}»`,
        item: "条目",
        open: "打开路线图",
        filter: "它的全部提案",
      },
      noRevision: "尚未发布",
      implementer: "实施者",
      noImplementer: "尚未指定",
      delegatedBy: "委托人",
      briefSection: "委托",
      materials: "关联材料",
      materialsEmpty: "还没有关联材料——实施者开出 PR 后挂在这里。",
      /** The impl section: the branch pair the proposal is implemented on, its PR and its patch. */
      impl: {
        title: "实现",
        info: "提案实现所在的 head 分支，以及衡量它的 base 分支。patch 是两条分支分叉（merge-base）以来 head 上的全部改动；之后为 head 开出的 PR 挂在这里。",
        empty: "还没有登记实现。",
        branchOfPr: "这张 PR 的分支",
        openBranch: "在 GitHub 上打开这条分支",
        noBranchLink: (reason: string) => `这条分支没有 GitHub 链接：${reason}`,
        pr: "PR",
        noPr: "尚未开 PR",
        statComputing: "正在统计改动…",
        statUnavailable: (reason: string): string => `统计不出改动：${reason}`,
        statOpen: "打开 diff",
        statFiles: (n: number): string => `${n} 个文件`,
        compare: "在 GitHub 上比较",
      },
      /** The impl branch's diff view: a changed-files tree and each file's hunks. */
      implDiff: {
        open: "查看 diff",
        title: "改动",
        files: "改动的文件",
        loading: "正在读取 diff…",
        loadFailed: "没能读到 diff",
        retry: "重试",
        empty: "head 上没有超出 base 的改动。",
        emptyWhitespace: "忽略空白后没有改动。",
        totals: (files: number, additions: number, deletions: number): string =>
          `${files} 个文件，+${additions} −${deletions}`,
        layout: "排版",
        unified: "统一",
        split: "并排",
        ignoreWhitespace: "忽略空白",
        rootDir: "（根目录）",
        status: {
          added: "新增",
          deleted: "删除",
          modified: "修改",
          renamed: "改名",
        } as Record<"added" | "deleted" | "modified" | "renamed", string>,
        renamedFrom: (from: string): string => `由 ${from} 改名`,
        binary: "二进制文件，不显示内容。",
        tooLarge: (kib: number): string => `文件超过 ${kib} KiB，只给增删数。`,
        diffLimit: (mib: number): string =>
          `整个 diff 已到 ${mib} MiB 的上限，这个文件只给增删数。`,
        noPatch: "GitHub 没有给出这个文件的补丁：它是二进制文件，或者太大。",
        noContent: "没有内容改动。",
        fromGithub: (reason: string): string =>
          `镜像暂时答不出（${reason}），这里是 GitHub 比较给的补丁：最多列 300 个文件，二进制或过大的文件没有补丁，也不能忽略空白。`,
        truncated: (n: number): string => `GitHub 一次比较最多列 ${n} 个文件，其余未列出。`,
      },
      /** Comments on a scope or test entry, a changed file, or changed lines. */
      targets: {
        commentScope: "评论这条 scope",
        commentTest: "评论这条测试",
        commentFile: "评论这个文件",
        commentLines: "评论这几行",
        commentingOn: "评论的是",
        clearSelection: "取消选择",
        hint: "点行号再 Shift 点另一行，或拖选几行，即可评论这一段。",
        oneSide: "请在同一侧选行：删去的行与新增的行属于改动前后两个文件。",
        count: (n: number): string => `${n} 条评论`,
        lines: (side: "old" | "new", start: number, end: number): string =>
          `${start === end ? `第 ${start} 行` : `第 ${start}–${end} 行`}（${side === "old" ? "改动前" : "改动后"}）`,
        onScope: (kind: string, file: string): string => `Scope · ${kind} ${file}`,
        onTest: (file: string): string => `测试 · ${file}`,
        onFile: (path: string): string => `改动的文件 · ${path}`,
        onRevision: (n: number): string => `第 ${n} 修订`,
        outdated: "过时",
        outdatedHint: "写于更早的 head 或 base 上，分支此后已经前进。",
        showLines: "展开当时的行",
        hideLines: "收起当时的行",
      },
      materialKind: {
        pr: "PR",
        issue: "Issue",
        branch: "分支",
        doc: "文档",
        ticket: "工单",
        url: "链接",
      } as Record<string, string>,
      /** A `pr` material's state on GitHub. */
      materialStatus: {
        draft: "草稿",
        open: "待合并",
        merged: "已合并",
        closed: "已关闭",
      } as Record<string, string>,
      scope: "范围",
      scopeEmpty: "作者尚未列出拟改的文件。",
      scopeFile: "文件",
      openFile: "在提案右侧打开",
      filePanel: {
        label: "文件",
        close: "关闭文件",
        copyPath: "复制路径",
        resize: "调整文件面板宽度",
        loadFailed: "读不到这个文件",
        binary: "二进制文件，这里不显示",
        truncated: "只显示前 512 KB",
        matches: (n: number) => `${n} 行匹配`,
        noMatch: "没有一行匹配这个名称模式",
      },
      scopePattern: "名称模式",
      scopeRoot: "仓库目录",
      scopeWorkspace: "共享工作区",
      scopeKind: { edit: "修改", new: "新建", delete: "删除", rename: "改名" },
      scopeState: {
        exists: "存在",
        new: "未创建",
        missing: "不存在",
        deleted: "已删除",
        renamed: "待改名",
      },
      scopeMissingHint: (where: string): string => `在 ${where} 下找不到这个文件`,
      tests: "测试",
      testsEmpty: "作者尚未列出相关的测试。",
      testKind: { existing: "已有", new: "拟增", delete: "删除" },
      testMissing: "文件不存在",
      testMissingHint: (where: string): string => `标为已有，但在 ${where} 下找不到这个文件`,
      testsShowMore: (n: number): string => `再显示 ${n} 条`,
      testsShowLess: "收起",
      testGroupToggle: (group: string): string => `折叠或展开 ${group} 组`,
      testGroupsUndeclared: "未声明的分组",
      testGroupsUndeclaredNote:
        "这些分组已不在「设置 → 插件 → 公司提案」的声明中，下次发布须把其中的测试移到已声明的分组。",
      sections: "正文",
      sectionsEmpty: "作者还没有发布正文。",
      events: "事件",
      sessions: "实施会话",
      openSession: "打开会话",
      discussions: "讨论",
      discuss: "讨论",
      discussHint: (who: string): string =>
        `以 ${who} 开一个临时会话讨论这份提案；结论只送到它的工位一次`,
      discussOpened: "已开讨论会话",
      discussionOpen: "进行中",
      discussionConcluded: "已送出结论",
      comment: "评论",
      comments: (n: number): string => `${n} 条评论`,
      commentPlaceholder: "对这段文字说点什么…",
      commentSelection: "评论所选文字",
      commentParagraph: "评论这一段",
      selectionHint: "选中正文里的一段文字即可评论",
      selectedText: "所选文字",
      selectionNotPlaced: "没能在正文里定位所选文字，请重新选择。",
      sectionComments: (n: number): string => `本节 ${n} 条评论`,
      staleComments: "旧修订上的评论",
      commentedOn: (quote: string): string => `「${quote}」`,
      addComment: "添加评论",
      commentEdited: "评论已更新",
      commentDeleted: "评论已撤回",
      commentAdded: "评论已记下，点「请求整改」发给作者",
      pending: "待发",
      resolved: "已解决",
      resolvedNote: (text: string): string => `已解决：${text}`,
      fromRevision: (n: number): string => `第 ${n} 修订的文字`,
      showResolved: (n: number): string => `${n} 条已解决`,
      requestChanges: (n: number): string => (n > 0 ? `请求整改（${n}）` : "请求整改"),
      requestChangesTitle: "请求整改",
      requestChangesConfirm: (n: number): string =>
        `把 ${n} 条待发评论合成一批发给作者？作者会逐条处理并发布新的修订。`,
      changesRequested: "已发给作者",
      approve: "认可并请求合并",
      approveTitle: "认可提案",
      approveConfirm: (title: string): string =>
        `认可「${title}」并请求合并？实施者会把它合入主干。`,
      approved: "已认可，已通知实施者合并",
      reject: "拒绝",
      rejectTitle: "拒绝提案",
      rejectConfirm: (title: string): string => `拒绝「${title}」？`,
      rejectReason: "理由",
      rejectReasonHint: "一句话，记在事件里，作者能看到",
      rejected: "已拒绝",
      markMerged: "标记已合并",
      markMergedTitle: "标记已合并",
      markMergedConfirm: (title: string): string => `把「${title}」标记为已合并？`,
      merged: "已标记为已合并",
      /** One line per event on the timeline, by kind. */
      event: {
        notify_failed: "有人没收到通知",
        created: "创建了提案",
        revised: (n: number): string => `发布了第 ${n} 修订`,
        ready: "标记为已就绪",
        changes_requested: (n: number): string => `请求整改（${n} 条评论）`,
        implementation_started: (who: string): string => `请 ${who} 开始实施`,
        material_added: (label: string): string => `添加了材料 ${label}`,
        feedback: "发来实施反馈",
        runtime_feedback: "发来运行时反馈",
        resolved: "解决了一条评论",
        approved: "认可并请求合并",
        merged: "报告已合并",
        rejected: "拒绝了提案",
        brief_edited: "改写了简介",
        author: (from: string, to: string): string => `把作者从 ${from} 换成了 ${to}`,
        discussion_started: (who: string): string => `开了与 ${who} 的讨论`,
        discussion_concluded: "把讨论的结论送到了负责人的工位",
      },
      /** The capsule a `proposal:<n>` reference renders as: number, title, and the unread count when there is one. */
      capsule: (n: number, title: string): string => `#${n} ${title}`,
      capsuleUnread: (n: number): string => `${n} 条未读`,
      openProposal: "打开提案",
      /** The PR graph: the delivery repository's open PRs drawn as a commit graph, reached from the queue and from a proposal. */
      graph: {
        title: "PR 关系图",
        open: "关系图",
        openTitle: "打开 PR 关系图",
        openForProposal: "在关系图里看这份提案",
        info: "交付仓库上每张 open PR 的 head 是一个节点，按提交祖系从底座分支一层层叠上去，最新的在上。节点标出它是哪份提案的 impl PR、比下一层多几个提交，以及各 origin 上同名分支的 PR 与它的关系。链按手册的 stack 规则读：穿过已合并、已关闭的层，分叉点落在下一层内部的层仍在链上、标为待重排（底座分支前进之后，最底一层同样如此），分叉处取继续往上走的那一支。底座上可以并排起几个 stack，各自画成一条线，各自的最后一层标为链顶。要靠路线图位次才能决定的分叉，图只标出来、不给链顶。",
        refresh: "刷新",
        loadFailed: "关系图读取失败",
        partial: "关系图不完整，以下各项没读到：",
        base: "底座",
        baseBehind: (n: number): string => `落后 ${n}`,
        showOthers: "显示其他 PR",
        showOthersHint: "画出交付仓库上全部 open PR，而不只是本组织的提案及其所叠在的 PR",
        connector: "不是本组织的提案：因为有提案的 PR 叠在它上面才画出",
        search: {
          label: "在 PR 关系图中搜索",
          placeholder: "#PR、proposal 194、分支名或标题",
          count: (at: number, of: number): string => `${at}/${of}`,
          none: "无匹配",
          close: "关闭搜索",
        },
        baseStacks: (n: number): string => `底座上 ${n} 个 stack`,
        top: "链顶",
        fork: "分叉",
        offReason: (reason: string, at: string, relation: string, base: string): string =>
          ({
            "old-line": `旧线：相对 ${at} ${relation}`,
            unread: `没能与 ${at} 比对`,
            "no-base": `base ${base} 不是任何 open、已合并或已关闭 PR 的分支`,
            "not-taken": `分叉点 ${at} 处没被取的一支`,
            above: `叠在链外的 ${at} 上`,
            cycle: "声明的 base 互相成环",
          })[reason] ?? reason,
        offMissing: (base: string, proposal: number | null): string =>
          `${proposal === null ? `base ${base}` : `#${proposal} 登记的 base ${base}`} 既不是任何提案的 impl 分支，也不是任何 open PR 的 head：先为它登记提案或开 PR。`,
        offClaimed: (base: string, proposal: number, pr: string): string =>
          `#${proposal} 登记了已合并的 ${pr}，base ${base} 因此离开了图：改为在 #${proposal} 上登记仍在链上的分支。`,
        via: (state: string, n: number): string =>
          state === "closed" ? `经已关闭的 #${n}` : `经已合并的 #${n}`,
        viaClosedTitle: (n: number): string =>
          `声明的 base 是 #${n} 的分支，#${n} 未合并即关闭：这一层仍带着 #${n} 的提交，重排到下一层之上才会去掉。`,
        viaMergedTitle: (n: number): string =>
          `声明的 base 是 #${n} 的分支，#${n} 已合并：链从 #${n} 自己的 base 接着往下走。`,
        stale: "待重排",
        staleTitle: (behind: number): string =>
          `下一层在这一层分出之后又前进了 ${behind} 个提交，分叉点在它自己那一层里：仍在链上，等重排。`,
        staleBase: (base: string, behind: number): string =>
          `落后 ${base} ${behind} 个提交，待重排`,
        staleBaseTitle: (base: string, behind: number): string =>
          `${base} 在这一串分出之后又前进了 ${behind} 个提交，分叉点在 ${base} 自己的历史上：整串仍在链上，等重排到 ${base} 的最新提交上。`,
        noProposal: "无提案",
        proposalRef: (n: number): string => `提案 #${n}`,
        ahead: (n: number): string => `+${n}`,
        aheadTitle: (n: number, base: string): string => `比 ${base} 多 ${n} 个提交`,
        relation: {
          same: "相同",
          ahead: "领先",
          behind: "落后",
          diverged: "分叉",
          unknown: "未知",
        } as Record<string, string>,
        originTitle: (origin: string, n: number, relation: string): string =>
          `${origin} 上同名分支的 PR #${n}：${relation}`,
        mergedFoldShow: (n: number): string => `另有 ${n} 份已合入的提案未列出——显示`,
        mergedFoldHide: (n: number): string => `收起 ${n} 份已合入的提案`,
        mergedFoldTitle: "不在链上的已合入提案已经结束，收起后列表里只剩还需要处理的",
        segments: {
          noRoadmap: "未归属路线图",
          openRoadmap: "打开路线图",
          prs: (n: number): string => `${n} 个 PR`,
          folded: (n: number): string => `已折叠 ${n} 个 PR——点上方的路线图展开`,
        },
        offSection: "链外的 PR",
        offSectionHint:
          "画在图上、但不在链上的 PR，各带原因：旧线、分叉处没被取的一支，或叠在这两类之上的层。",
        detached: "画不出来的 PR",
        detachedHint:
          "声明的 base 既走不到底座分支，也走不到任何一张 open PR（穿过已合并、已关闭的 PR 也不行），或者 base 互相成环。这与「不在链上」不是一回事。",
        unplaced: "实现不在图上的提案",
        deploymentsOff: "不在图上的部署",
        deploymentsOffHint:
          "读不到它此刻跑的 commit（没有 url 的部署不报 commit），或这个 commit 与图上任何一层都比不出来（例如只在某台机器本地部署线上的提交）。",
        deploymentTitle: (
          id: string,
          commit: string,
          describe: string | null,
          ahead: number | null,
        ): string =>
          `部署 ${id} 跑在 ${describe ?? commit}${ahead !== null && ahead > 0 ? `，比这一层多 ${ahead} 个提交` : ""}`,
        deploymentUnread: "读不到 commit",
        unplacedHint:
          "登记了实现，但它不在图上的任何节点；每行写明原因：已合并、已在底座分支里、已关闭、开在别的仓库、这里有一张 open PR 带着它的分支（登记的是另一张），或者没读到（impl branch 的 head 不在交付仓库上，或 PR 读不到）。",
        unplacedReason: (reason: string, at: string, into: string, base: string): string =>
          ({
            counterpart: `${at} 带着它的分支`,
            merged: `已合进 ${into}`,
            "in-base": `已在 ${base} 里`,
            closed: "已关闭",
            "open-elsewhere": "开在别的仓库",
            unread: "没读到",
          })[reason] ?? reason,
        empty: "交付仓库上没有 open PR，图上只有底座。",
        focusMissing: (n: number): string =>
          `提案 #${n} 没有登记 impl PR，或它的 impl PR 不在交付仓库上。`,
        checkedAt: (when: string): string => `读取于 ${when}`,
        summary: (nodes: number, onChain: number): string => `${nodes} 张 PR，${onChain} 张在链上`,
        openPr: "在 GitHub 上打开",
        branchNode: "分支",
        branchNodeTitle: "impl 分支，尚未开 PR",
        deploy: {
          menu: "部署",
          menuTitle: "部署这张 PR 的 head",
          to: (name: string): string => `部署到 ${name}`,
          dockOpen: (pr: string, name: string): string => `查看 ${pr} 部署到 ${name} 的过程`,
          dockDismiss: "移除",
          dockTitle: "部署",
          none: "本组织还没有部署 Action：由 company workflow 贡献（penguin org workflow put）",
          loadFailed: "部署 Action 读取失败",
          title: (name: string): string => `部署到 ${name}`,
          what: (pr: string, head: string): string =>
            `在服务器上运行部署 Action，部署 ${pr} 的 ${head}。`,
          action: "Action",
          close: "关闭",
          running: "部署中…",
          succeeded: "部署成功",
          failed: (exit: number | null, error: string | null): string =>
            `部署失败${exit === null ? "" : `（退出码 ${exit}）`}${error === null ? "" : `：${error}`}`,
          refused: (reason: string): string => `部署被拒绝：${reason}`,
          noOutput: "（还没有输出）",
          keepsRunning: "关闭对话框不会停止部署；它会留在右下角，点击即可回来。",
        },
      },
    },
  },
  /**
   * The status bar along the bottom of the shell (the admin's own harness view): the
   * machine on the left, the harness on the right. The three right-side labels are the
   * user's own field names and stay the same words in both languages.
   */
  statusBar: {
    /** The bar's left side — the machine the user is working on. */
    cpu: "CPU",
    memory: "内存",
    /** The CPU read while the sampler's first window is still open. */
    measuring: "测量中",
    /** The memory pair, e.g. `6.2 / 16 GB`. */
    memoryOf: (used: string, total: string): string => `${used} / ${total} GB`,
    cpuTooltip: "当前工作所在 machine 的整机 CPU 利用率",
    memoryTooltip: "当前工作所在 machine 的已用 / 总内存",
    /** The session counts. The format is the user's own and stays identical in both languages. */
    sessions: (running: number, all: number): string => `session: ${running} / ${all}`,
    sessionsTooltip: "所有 machine 当前运行中 / 我查看过的",
    /** The list the counts open. */
    listTitle: "运行中 / 我查看过的 Session",
    listEmpty: "当前没有运行中或查看过的 Session",
    /** The one-time mark a Session the user has opened carries once it goes idle. */
    markedIdle: "已空闲",
    runningLabel: "运行中",
    idleLabel: "空闲",
    remove: "不再关注这个 Session",
    removeHint: "不再关注；「查看」计数随之减一",
  },
  /**
   * The problem report (the UI package's `ReportStrings`): 「[报告问题]」 after a failure, the
   * report dialog it opens, and the notice a crashed part of the page shows.
   */
  report: {
    action: "报告问题",
    title: "报告问题",
    lead: "这可能是 PenguinHarness 的缺陷，也可能来自网络、模型服务或所连的机器。如果你认为问题出在 PenguinHarness，欢迎到 GitHub 提交 issue，帮助改进这个开源项目。",
    check: "报告已去掉密钥、Token 与个人路径一类的内容，发送前仍请检查有没有不想公开的信息。",
    label: "报告",
    copy: "复制",
    copied: "已复制报告",
    copyFailed: "没能复制，请选中报告手动复制",
    fileIssue: "到 GitHub 提交 issue",
    crashed: "[出错了]：这部分页面没能显示",
    reload: "重新加载",
  },
  errors: {
    networkError: "网络错误，请检查连接",
    /**
     * An answer that is not the server's: no JSON came back. Something between the page and the
     * server answered in its place, and the generic failure would blame the server.
     */
    notTheServer: {
      /** A web page came back: a dev server or reverse proxy in front did not forward the request. */
      page: (status: number) =>
        `收到的是一个网页（HTTP ${status}），不是服务端的答复——页面与服务端之间的开发服务器或反向代理没有转发这个请求。`,
      /** A proxy answered: a gateway status, or a proxy's own header on the answer. */
      proxy: (status: number) =>
        `中间的代理代为答复（HTTP ${status}），请求没有到达服务端。本机与局域网地址应绕过代理。`,
      other: (status: number, type: string) =>
        `收到的不是服务端的答复（HTTP ${status}${type === "" ? "" : `，${type}`}）。`,
    },
    /** The error boundary's fallback: the page failed to render. */
    renderFailed: "页面渲染出错了。",
    renderFailedHint: "重新加载通常能恢复；反复出现时，错误详情在浏览器的开发者工具里。",
    reload: "重新加载",
    modelCredentialMissing: (modelId: string) =>
      `模型 ${modelId} 还没有可用的 API key，请先在「模型」页为它配置`,
    noDefaultModel: "该 Project 还没有默认模型，请先在「模型」页添加模型并设为默认",
    /** Localized text for the common server error codes (server error messages are English-only); looked up by ApiError.code in apiErrorText, falling back to the raw message for unmapped codes. */
    byCode: {
      head_moved: "这张 PR 的 head 已经变了：刷新关系图再部署。",
      deploy_busy: "这个部署正在运行，等它结束再部署。",
      invalid_credentials: "用户名或密码错误。",
      too_many_attempts: "登录失败次数过多，请稍后重试。",
      password_mismatch: "当前密码不正确。",
      invalid_password: "密码至少 8 位。",
      admin_required: "仅管理员可执行此操作。",
      theme_invalid: "主题包未通过检查。",
      theme_id_reserved: "这个 id 属于内置主题。请在 pack.json 里换一个 id 再导入。",
      theme_exists: "服务器上已有同 id 的主题包。",
      theme_too_large: "主题包超出了导入限制。",
      theme_api_unsupported: "这个主题包是为更新版本的应用写的。",
      theme_builtin: "内置主题包不能移除。",
      theme_not_found: "该主题包已不存在。",
      themes_unavailable: "这个服务端的构建不含内置主题包的源文件，暂时无法导入或导出主题包。",
      desktop_single_user: "桌面应用为单用户模式，用户管理不可用。",
      not_found: "资源不存在，或你没有访问权限。",
      trace_body_not_found: "这段内容已不在这个对话的 Trace 中。",
      machine_refused: "机器拒绝了这次读取。",
      machine_no_answer: "机器没有回应。",
      machine_not_found: "这台机器不在当前 Project 的机器列表中。",
      machine_outdated: "这台机器上的版本较旧，请在「机器管理」更新它。",
      plugin_not_installed: "这个 Agent 上已经没有这个插件的任何部件。",
      workbench_disabled: "这个工作台已关闭。可以在 Agent 设置的「插件 › 工作台」里打开它。",
      machine_answered: "机器给出的应答无法使用，请重试。",
      trace_changed: "读取期间这个对话的 Trace 一再变化，请重试。",
      internal: "服务器内部错误，请稍后重试。",
      agent_not_found: "该 Agent 已不存在。",
      job_running: "这台机器上有任务在执行，请等它完成。",
      password_refused:
        "那台机器拒绝了保存的密码——请在机器的 SSH 设置里重新填写，保存后会自动重试。",
      not_kept_connected: "本服务端没有保持这台机器的连接，无需重连——请用「启动服务」启动它。",
      unknown_agent: "该 Agent 不存在于本 Project。",
      agent_exists: "该 Agent id 已被占用。",
      agent_deleting: "该 Agent 正在删除中。",
      project_exists: "该 Project id 已被占用。",
      project_not_found: "该 Project 已不存在，或你没有访问权限。",
      modelscope_refresh_failed: "魔搭授权连续自动续期失败，请在「模型」页重新授权。",
      cannot_delete_last_project: "这是最后一个 Project，不能删除。",
      user_exists: "该用户名已被占用。",
      user_not_found: "该用户已不存在。",
      cannot_delete_admin: "内置 admin 不可删除。",
      member_not_found: "该用户不是本 Project 的成员。",
      already_member: "该用户已是本 Project 的成员。",
      already_owner: "该用户已是本 Project 的所有者。",
      memory_import_confirm_required: "本次导入会覆盖或删除已有记忆，请确认后继续。",
      schedule_exists: "已存在同名定时任务。",
      schedule_not_found: "该定时任务已不存在。",
      model_not_addable: "该分组只承载内置模型，不能再添加其他模型；请在自定义分组中添加。",
      penguin_go_protocol_fixed: "Penguin Go 固定使用 MMSP 协议，不能改为其他协议。",
      model_not_routable:
        "该模型 ID 无法路由：厂商分组按模型 ID 开头的厂商前缀（gpt-、claude-、gemini-、glm-、kimi-、deepseek-、minimax-）路由。请在自定义分组中添加该模型，并选择或检测其接口协议。",
      unknown_skill: "所选目录下没有这个技能。",
      unknown_plugin: "该插件不在插件库中。",
      goal_plugin_not_installed:
        "目标模式需要 goal 插件——请先在插件库中为该 Agent 安装，并确认其钩子包已启用。",
      prompt_hook_not_installed:
        "这个 Agent 已没有该开关所需的钩子包，或钩子已关闭。请关闭这个开关，或重新安装对应插件。",
      skill_too_large: "该技能目录过大，超出了导入限制。",
      hook_too_large: "该钩子包过大，超出了导入限制。",
      workbench_too_large: "该工作台的源码过大，超出了导出限制。",
      benchmark_busy:
        "这个 Benchmark 正在评估：它的 .jobs/ 里还有没跑完的运行，现在覆盖，进行中的评估会接着写进新导入的副本。请等评估结束后再覆盖。",
      file_not_found: "该文件已不存在。",
      not_pending: "该插话已随本轮送达模型，无法撤回。",
      follow_up_started: "该跟进消息已开始发送，无法撤回。",
      file_too_large: "文件过大。",
      too_many_files: "一条消息附加的文件过多。",
      payload_too_large: "请求体过大。",
      dir_not_absolute: "目录必须是绝对路径。",
      dir_not_found: "该目录不存在或不可访问。",
      dir_permission_denied: "没有读取该目录的权限。",
      dir_write_denied: "没有在该目录中新建的权限。",
      not_a_dir: "该路径不是目录。",
      path_not_found: "该路径不存在。",
      reveal_failed: "无法打开文件夹。",
      workspace_missing: "该 Session 的 Workspace 已不存在。",
      workspace_not_found: "该 Workspace 不存在或不是目录。",
      session_not_found: "该 Session 已不存在，或你没有访问权限。",
      session_forbidden: "你没有访问该 Session 的权限。",
      session_deleting: "该 Session 正在删除中。",
      approval_not_found: "该授权请求已处理或已失效。",
      process_not_found: "该后台进程已结束或已被移除。",
      process_running: "该后台进程仍在运行，请先结束再移除。",
      memory_file_not_found: "该记忆文件已不存在。",
      memory_scope_not_found: "该记忆范围已不存在。",
      task_in_progress: "该 Session 已有任务在运行。",
      compacting: "该 Session 正在压缩上下文，暂不接受新的输入。",
      shutting_down: "服务正在关闭，请稍后重试。",
      platform_rate_limited: "平台授权请求过于频繁，请等待倒计时结束后重试。",
      // The three "cannot compact" reasons each have their own server code, so each keeps its
      // own explanation here — collapsing them into one sentence would tell a user who just
      // compacted that they have never spoken.
      compaction_not_configured: "该 Agent 没有配置上下文压缩。",
      same_model: "本会话已在使用该模型。",
      model_not_configured: "所选模型不在本 Project 的模型配置中。",
      model_unavailable: "所选模型暂不可用（例如还没有 API key），请先在「模型」页配置。",
      nothing_to_compact: "当前上下文还没有可压缩的内容（尚未完成一轮对话）。",
      already_compacted: "刚刚压缩过，之后还没有新的对话，无需重复压缩。",
      version_conflict: "快照版本不高于当前版本。",
      invalid_title: "标题无效。",
      invalid_proxy_url: "代理地址无效：应为 http(s):// 或 socks5:// 代理 URL，或 主机[:端口]。",
      invalid_image_compression: "压缩阈值无效：请填写允许范围内的整数 MB。",
      invalid_trace: "该文件不是有效的 Trace 文件。",
      trace_not_found: "该 Trace 文件已不存在。",
      trace_session_exists: "该 Agent 已存在同名 Session，无法导入重复的 Trace。",
      feishu_secret_required: "需要填写 App Secret。",
      feishu_not_bound: "该 Session 尚未绑定飞书。",
      feishu_no_chat: "尚未收到飞书消息：先在飞书中给机器人发一条消息。",
      feishu_send_failed: "飞书消息发送失败。",
      telegram_token_required: "需要填写 Bot Token。",
      telegram_token_invalid: "Bot Token 格式不正确：应形如「数字:密钥」。",
      telegram_not_bound: "该 Session 尚未绑定 Telegram。",
      telegram_no_chat: "尚未收到 Telegram 消息：先在 Telegram 中给机器人发一条消息。",
      telegram_send_failed: "Telegram 消息发送失败。",
      discord_token_required: "需要填写 Bot Token。",
      discord_token_invalid: "Bot Token 格式不正确：应为三段以点分隔的字符串，从开发者后台复制。",
      discord_not_bound: "该 Session 尚未绑定 Discord。",
      discord_no_chat: "尚未收到 Discord 消息：先在 Discord 中给机器人发一条消息。",
      discord_send_failed: "Discord 消息发送失败。",
      wechat_no_chat: "尚未收到微信消息：先在微信中给机器人发一条消息。",
      wechat_send_failed: "微信消息发送失败。",
      wechat_needs_recent_message:
        "微信暂时不接受机器人发消息：先在微信里给机器人发一条消息，再发送测试消息。",
      another_channel_enabled: "该会话已启用另一渠道的连接：先停用它，再启用当前渠道。",
      // Deliberately names nothing about the other conversation: it may live in a Project
      // this user cannot see, and the remedy does not depend on knowing which one it is.
      account_enabled_elsewhere: "该机器人的连接已在另一个会话中启用：先在那边停用，再在此启用。",
      messaging_disable_before_clear: "先停用该渠道的连接，才能清除其凭证。",
      messaging_disable_before_scan: "先停用该渠道的连接，才能重新扫码绑定。",
      company_mode_off: "本服务器已关闭公司模式。",
      org_not_found: "该组织已不存在。",
      org_exists: "该组织 id 已被占用。",
      org_invalid: "该组织的配置文件需要修复，修好前不接受改动。",
      invalid_org_id: "组织 id 无效：2~64 位，小写字母开头，仅小写字母、数字与下划线。",
      employee_not_found: "该 Agent 不是本组织的员工。",
      employee_exists: "该 Agent 已是本组织的员工。",
      calendar_event_exists: "已存在同名日程。",
      calendar_event_not_found: "该日程已不存在。",
      desk_unavailable: "无法打开工位会话。",
      agent_employed: "该 Agent 仍是组织的员工：先在公司模式让其离任，再删除。",
      agent_folder_busy:
        "其他程序正占用该 Agent 目录中的文件，目录无法移走，未删除任何内容。关闭该程序后重试。",
      ticket_not_found: "该工单已不存在。",
      ticket_invalid: "该工单文件需要修复，修好前不接受改动。",
      ticket_session_failed: "无法发起工单会话。",
      handbook_file_not_found: "该文档已不存在。",
      handbook_index_required: "手册索引（README.md）不能删除。",
      browser_unavailable:
        "浏览器现在不可用：内置浏览器需要打开 PenguinHarness 桌面应用，你的 Chrome 需要连上 PenguinHarness Browser 扩展。",
      source_not_found: "找不到这个浏览器配置文件。",
      import_declined: "你没有在 Chrome 中允许这次导入。",
      extension_outdated: "Chrome 中的 PenguinHarness Browser 扩展版本过旧，请更新后重试。",
      shell_unreachable: "无法联系桌面应用。",
      timeout: "操作超时，请重试。",
    },
  },
};

/** Dictionary shape (constrains the English dictionary so keys and function signatures line up). */
export type Strings = typeof zh;

/**
 * Runtime active dictionary (live binding): the locale Provider calls setActiveStrings
 * to switch before render, and remounts the whole tree keyed by locale so every `S.x`
 * read reflects the current language.
 */
export let S: Strings = zh;

export function setActiveStrings(next: Strings): void {
  S = next;
}
