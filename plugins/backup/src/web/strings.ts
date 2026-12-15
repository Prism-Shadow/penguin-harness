/**
 * Backup & move's UI copy: its own zh and en tables, outside the app dictionaries. Read as `S`
 * inside this folder: the face's live view (`defineStrings` in @prismshadow/penguin-web-plugin)
 * answers from the table of the language on screen, so components keep reading `S.backup.*` at
 * render time and a language switch still reaches them. A new string is added here, to both
 * tables, and nowhere else — `en` is typed by `zh`, so a key missing from it is a type error.
 */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const zh = {
  backup: {
    /** The page's name on the rail and over the pane, and its "?" beside the heading. */
    title: "备份与迁移",
    info: "把整个安装——全部 Project、Agent、对话与 Trace、临时工作区、账号与设置、模型配置、已装插件——打成一个备份文件，可以在本机或另一台电脑（Windows、macOS、Linux 之间任意方向）上恢复原样。恢复会替换整个数据根，原有数据整体挪到旁边保留，不会删除。",
    /** Shared words. */
    cancel: "取消",
    close: "关闭",
    back: "上一步",
    next: "下一步",
    delete: "删除",
    loadFailed: (reason: string): string => `无法读取：${reason}`,
    actionFailed: (reason: string): string => `操作失败：${reason}`,
    showInFolder: "在文件夹中显示",
    copyPath: "复制路径",
    copyCommand: "复制命令",
    /** Between the items of a list in a sentence. */
    listJoin: "、",
    counts: (projects: number, agents: number, sessions: number): string =>
      `${projects} 个 Project、${agents} 个 Agent、${sessions} 个对话`,

    /** The Backup section. */
    section: "备份",
    sectionHint: "整个安装打成一个文件，可在另一台电脑上恢复。",
    backUpNow: "立即备份",
    /** The page's line while a backup runs (the dialog may be closed). */
    running: "正在备份…",
    lastDone: (file: string): string => `上次备份：${file}`,
    lastFailed: (reason: string): string => `上次备份没有完成：${reason}`,
    download: "下载",

    /** The backup dialog. */
    dialog: {
      title: "立即备份",
      measuring: "正在统计要备份的内容…",
      measureFailed: (reason: string): string => `无法统计：${reason}`,
      includes: "将要带上的内容",
      parts: {
        traces: "对话与 Trace",
        agentState: "Agent State（含版本历史与快照）",
        workspaces: "临时工作区",
        scratchpads: "草稿区",
        appData: "应用数据",
        plugins: "已装插件",
        logs: "日志",
        settings: "账号与设置",
      },
      /** The counts, then what is left out. */
      contents: (counts: string): string => `${counts}；缓存不备份，可再生成。`,
      includeLogs: "包含日志",
      total: "预计大小",
      outside: "数据根之外的 Workspace",
      outsideHint: "勾选的会打包进备份；不勾选的在恢复时只做路径对照，文件需另行拷贝。",
      outsideMissing: "不在本机",
      secrets: "包含密钥",
      secretsHint:
        "密钥以口令加密后随备份。恢复时需要同一口令；忘记口令就无法取回密钥，但其余内容照常可以恢复。",
      passphrase: "口令",
      passphraseAgain: "确认口令",
      passphraseMismatch: "两次输入的口令不一致",
      noSecrets: (list: string): string =>
        list === "" ? "留空即不带密钥。" : `留空即不带密钥，恢复后需要重新填写：${list}。`,
      secretKinds: {
        modelKeys: (n: number): string => `${n} 个模型 API key`,
        modelSignIns: (n: number): string => `${n} 个模型登录`,
        vaults: (n: number): string => `${n} 个 Agent 的 Vault`,
        bots: (n: number): string => `${n} 项消息机器人凭据`,
        sshPasswords: (n: number): string => `${n} 个机器 SSH 密码`,
        pluginSettings: (n: number): string => `${n} 项插件密钥设置`,
      },
      folder: "保存到",
      folderHint: "服务端所在电脑上的文件夹。",
      chooseFolder: "选择文件夹…",
      noSpace: (need: string, free: string): string =>
        `目标位置只有 ${free} 可用，备份最多可能需要 ${need}。请释放空间或换一个位置。`,
      start: "开始备份",
      /** Progress. */
      progress: "正在备份",
      progressIn: (project: string): string => `正在备份 ${project}`,
      progressServer: "正在备份服务端设置与数据库",
      progressNote: "对话与任务照常运行，不受影响。",
      amount: (done: string, total: string): string => `${done} / ${total}`,
      cancelBackup: "取消备份",
      /** The end. */
      done: "备份完成",
      doneLine: (size: string, seconds: string): string => `${size}，用时 ${seconds}`,
      seconds: (n: number): string =>
        n < 60 ? `${n} 秒` : `${Math.floor(n / 60)} 分 ${n % 60} 秒`,
      runningNote: (n: number): string => `这些对话的最后一轮可能不完整（${n} 个）。`,
      failed: "备份没有完成",
      cancelled: "备份已取消，没有留下文件。",
    },

    /** The automatic backups section. */
    schedule: {
      section: "自动备份",
      enabled: "定时自动备份",
      enabledInfo: "服务端按时把整个安装备份到一个文件夹，只保留最近几份。",
      suggest: "第一份备份已完成。要定期自动备份吗？",
      turnOn: "开启",
      dismiss: "不再提示",
      folder: "文件夹",
      folderHint: "服务端所在电脑上已存在的文件夹，如移动硬盘或网盘同步文件夹。",
      every: "频率",
      daily: "每天",
      weekly: "每周",
      everyInfo:
        "每天在设定的时刻进行；每周则在保存设置的那一天（星期几）的设定时刻进行。服务端没有运行而错过的一次，在下次启动后补做。",
      at: "时刻",
      keep: "保留份数",
      keepInfo:
        "只计本安装的自动备份：每次自动备份之后，删除这个文件夹里本安装较早的自动备份（按文件名与备份记录的来源判断）。手动存到这里的备份不计入、也不会删除，其他文件都不受影响。",
      keepInvalid: "1 到 100 之间的整数",
      secrets: "包含密钥",
      secretsInfo:
        "口令不保存：服务端只保存一把以口令加密的密钥，用它加密每份备份中的密钥。恢复这些备份时需要这个口令；忘记口令就无法取回密钥，但其余内容照常可以恢复。修改口令会换一把新的密钥。",
      passphrase: "口令",
      passphraseAgain: "确认口令",
      passphraseKeep: "留空则沿用现有口令",
      passphraseNeeded: "输入并确认一个口令",
      save: "保存",
      reset: "重置",
      saved: "已保存",
      lastSuccess: (when: string): string => `上次备份：${when}`,
      never: "还没有备份过",
      next: (when: string): string => `下次备份：${when}`,
      nextNow: "下次备份即将开始",
      running: "正在自动备份…",
      failed: (reason: string): string => `最近一次自动备份失败：${reason}`,
      failedInRow: (n: number, reason: string): string => `最近 ${n} 次自动备份都失败了：${reason}`,
      cancelled: "最近一次自动备份被取消，没有留下文件。",
      /** The system notification after three failures in a row. */
      notifyTitle: "自动备份连续失败",
      reasons: {
        folder_missing: "找不到文件夹，移动硬盘可能没有接上，或者网盘没有挂载。",
        no_space: "文件夹所在的磁盘空间不足。",
        not_a_folder: "这个路径是文件，不是文件夹。",
      } as Record<string, string>,
    },

    /** The restore section. */
    restore: {
      section: "从备份恢复",
      hint: "用一个备份替换本机的整个数据根；现有数据整体挪到旁边保留。",
      action: "从备份恢复…",
      browserHint: "恢复需要在服务端所在的电脑上进行：用桌面应用，或在终端运行",
      /** The last restore's report. */
      report: "上次恢复",
      reportLine: (when: string, file: string): string => `${when} 从 ${file} 恢复`,
      dismiss: "不再显示",
      pausedTitle: "定时任务与消息机器人尚未启用",
      pausedSchedules: "定时任务尚未启用",
      pausedMessaging: "消息机器人尚未启用",
      pausedHint:
        "旧电脑可能仍在运行它们；确认那边已停用后再启用，以免重复执行任务、争抢同一个机器人账号。",
      enableAll: "全部启用",
      enable: "启用",
      schedules: "定时任务",
      messaging: "消息机器人",
      enabled: "已启用",
      todo: "需要处理",
      missingSecrets: (n: number): string => `${n} 项密钥没有恢复，需要重新填写`,
      machines: (list: string): string => `需要为这些机器重新配置 SSH：${list}`,
      workspacesMissing: (n: number): string => `${n} 个 Workspace 没有找到`,
      conflicts: (n: number): string =>
        `${n} 个文件无法以原名写入，已放在数据根的 restored-conflicts/ 中`,
      links: (n: number): string => `${n} 个链接未能重建`,
      externalInside: (n: number): string =>
        `${n} 个随备份打包的 Workspace 原位置已有内容，已放在数据根的 restored-external/ 中`,
      pluginsPending: "插件将在服务端下次启动时重新安装",
      pluginsFailed: (list: string): string => `这些插件需要重新安装：${list}`,
      websites: "内置浏览器中的各网站需要重新登录",
      runningSessions: (n: number): string => `${n} 个对话在备份时正在运行，最后一轮可能不完整`,
      nothingTodo: "没有需要处理的事项。",
      /** The data roots moved aside. */
      aside: "恢复前的数据",
      asideHint: "恢复时被替换下来的数据根，从不自动删除。",
      deleteAside: "删除",
      deleteAsideTitle: "删除恢复前的数据？",
      deleteAsideBody: (size: string): string =>
        size === ""
          ? "这个文件夹将被永久删除，无法恢复。"
          : `这个文件夹（${size}）将被永久删除，无法恢复。`,
      sizeUnknown: "大小未知",
    },

    /** The restore steps (desktop). */
    wizard: {
      title: "从备份恢复",
      choose: "选择备份文件…",
      backupFiles: "备份文件",
      chooseHint:
        "选择一个 PenguinHarness 备份文件（.tar.gz）。确认替换之前随时可以取消，什么都不会改变。",
      reading: "正在读取备份…",
      summary: "备份摘要",
      createdAt: "备份时间",
      source: "来源",
      version: "应用版本",
      versionDiffers: (theirs: string, ours: string): string =>
        `这个备份由 ${theirs} 制作，本机是 ${ours}；恢复后会自动升级。`,
      contents: "内容",
      size: "大小",
      secrets: "密钥",
      secretsCarried: "已加密随包",
      secretsNone: "不带",
      /** Why a restore was refused or stopped, by its code (the shell's English sentence otherwise). */
      errors: {
        not_a_backup: "这个文件不是 PenguinHarness 备份，或者不完整。",
        damaged: "备份已损坏：有文件的校验和不符。数据没有改动。",
        format_too_new:
          "这个备份由更新版本的 PenguinHarness 制作，本机读不了。请先更新本机，再恢复。数据没有改动。",
        database_too_new:
          "这个备份由更新版本的 PenguinHarness 制作，本机读不了。请先更新本机，再恢复。数据没有改动。",
        wrong_passphrase: "口令不对。",
        passphrase_required: "这个备份带有密钥：输入口令，或选择跳过密钥。",
        server_holds_root:
          "另一个 PenguinHarness 服务端正在使用这个数据根。先退出它，再恢复。数据没有改动。",
        restore_busy: "同一个数据根的另一次恢复正在进行。",
        folder_in_use: "有程序正占用数据根或其中的文件，无法挪开。关闭它后再试。数据没有改动。",
        server_not_own:
          "数据根正被一个不是本应用启动的服务端使用，应用无法停止它。先退出它，再恢复。数据没有改动。",
        no_backup_chosen: "先选择要恢复的备份文件。",
        not_a_shell_step: "这个版本的桌面应用无法运行恢复。请更新应用后再试。数据没有改动。",
      } as Record<string, string>,
      checkUpdates: "检查更新",
      passphraseTitle: "输入口令",
      passphraseHint: "输入制作备份时设置的口令。",
      skipSecrets: "跳过密钥",
      skipSecretsHint: "其余内容照常恢复，密钥在恢复后手工填写。",
      mappingTitle: "路径对照",
      mappingHint:
        "这个备份来自别的路径。每个数据根之外的 Workspace 给出了本机上的建议位置，可以修改；留空即不对应（这些对话的 Workspace 将不存在，与目录被删时相同）。",
      packed: "已打包",
      packedHint: "随备份打包；目标位置已有内容时会放到数据根内的 restored-external/。",
      leaveOut: "留空即不对应",
      confirmTitle: "确认替换",
      confirmInUse: (aside: string): string => `现有数据将移到 ${aside} 保留，不会删除。`,
      confirmFresh: "本机的初始数据同样会挪开保留。",
      confirmLogout:
        "恢复会注销所有登录；桌面窗口会自动重新登录，其他人用原来的用户名与密码重新登录。",
      start: "开始恢复",
      progressTitle: "正在恢复",
      steps: {
        stopping: "停止服务端",
        unpack: "解包并校验",
        rewrite: "填回密钥、改写路径",
        replace: "替换数据根",
        starting: "启动服务端",
      },
      failed: "恢复没有完成",
      doneTitle: "恢复完成",
      firstRun: "从另一台电脑搬过来？可以从备份恢复全部数据。",
      firstRunAction: "从备份恢复…",
      notNow: "不用了",
    },
  },

  apiErrors: {
    desktop_shell_only: "这个操作只能在桌面应用自身的窗口中进行。",
    backup_running: "已经有一个备份正在进行。",
    no_backup_running: "没有正在进行的备份。",
    folder_not_found: "服务端所在的电脑上没有这个文件夹。",
    passphrase_required: "包含密钥需要一个口令。",
    human_required: "这个操作需要本人登录，Agent 的 API 令牌不能执行。",
  },
};

const en: typeof zh = {
  backup: {
    title: "Backup & move",
    info: "Packs the whole install — every Project, Agent, conversation and Trace, temporary Workspaces, accounts and settings, model configuration and installed plugins — into one backup file, which restores as it was on this computer or another one (in any direction between Windows, macOS and Linux). A restore replaces the whole data root; what was there is moved aside, whole, and never deleted.",
    cancel: "Cancel",
    close: "Close",
    back: "Back",
    next: "Next",
    delete: "Delete",
    loadFailed: (reason: string): string => `Could not read: ${reason}`,
    actionFailed: (reason: string): string => `Failed: ${reason}`,
    showInFolder: "Show in folder",
    copyPath: "Copy path",
    copyCommand: "Copy command",
    listJoin: ", ",
    counts: (projects: number, agents: number, sessions: number): string =>
      `${projects === 1 ? "1 Project" : `${projects} Projects`}, ${
        agents === 1 ? "1 Agent" : `${agents} Agents`
      }, ${sessions === 1 ? "1 conversation" : `${sessions} conversations`}`,

    section: "Backup",
    sectionHint: "The whole install in one file, to restore on another computer.",
    backUpNow: "Back up now",
    running: "Backing up…",
    lastDone: (file: string): string => `Last backup: ${file}`,
    lastFailed: (reason: string): string => `The last backup did not finish: ${reason}`,
    download: "Download",

    dialog: {
      title: "Back up now",
      measuring: "Counting what the backup holds…",
      measureFailed: (reason: string): string => `Could not count: ${reason}`,
      includes: "What the backup holds",
      parts: {
        traces: "Conversations and Traces",
        agentState: "Agent State (with version history and snapshots)",
        workspaces: "Temporary Workspaces",
        scratchpads: "Scratchpads",
        appData: "App data",
        plugins: "Installed plugins",
        logs: "Logs",
        settings: "Accounts and settings",
      },
      /** The counts, then what is left out. */
      contents: (counts: string): string =>
        `${counts}. Caches are not backed up: they are made again.`,
      includeLogs: "Include logs",
      total: "Estimated size",
      outside: "Workspaces outside the data root",
      outsideHint:
        "Ticked ones are packed into the backup. The others are only mapped to a new place on restore; copy their files yourself.",
      outsideMissing: "Not on this computer",
      secrets: "Include secrets",
      secretsHint:
        "Secrets go into the backup encrypted under a passphrase. A restore asks for the same passphrase; a forgotten passphrase cannot be recovered, and then the secrets are lost — everything else still restores.",
      passphrase: "Passphrase",
      passphraseAgain: "Confirm passphrase",
      passphraseMismatch: "The passphrases do not match",
      noSecrets: (list: string): string =>
        list === ""
          ? "Left empty, the backup carries no secrets."
          : `Left empty, the backup carries no secrets; after a restore, type in again: ${list}.`,
      secretKinds: {
        modelKeys: (n: number): string => (n === 1 ? "1 model API key" : `${n} model API keys`),
        modelSignIns: (n: number): string => (n === 1 ? "1 model sign-in" : `${n} model sign-ins`),
        vaults: (n: number): string => (n === 1 ? "1 Agent's vault" : `${n} Agents' vaults`),
        bots: (n: number): string =>
          n === 1 ? "1 messaging bot credential" : `${n} messaging bot credentials`,
        sshPasswords: (n: number): string =>
          n === 1 ? "1 machine SSH password" : `${n} machine SSH passwords`,
        pluginSettings: (n: number): string =>
          n === 1 ? "1 secret plugin setting" : `${n} secret plugin settings`,
      },
      folder: "Save to",
      folderHint: "A folder on the computer the server runs on.",
      chooseFolder: "Choose folder…",
      noSpace: (need: string, free: string): string =>
        `Only ${free} is free there; the backup may need up to ${need}. Free some space or choose another place.`,
      start: "Start backup",
      progress: "Backing up",
      progressIn: (project: string): string => `Backing up ${project}`,
      progressServer: "Backing up the server's settings and database",
      progressNote: "Conversations and tasks keep running.",
      amount: (done: string, total: string): string => `${done} / ${total}`,
      cancelBackup: "Cancel backup",
      done: "Backup finished",
      doneLine: (size: string, seconds: string): string => `${size}, in ${seconds}`,
      seconds: (n: number): string => (n < 60 ? `${n} s` : `${Math.floor(n / 60)} min ${n % 60} s`),
      runningNote: (n: number): string =>
        n === 1
          ? "1 conversation was running: its last turn may be incomplete."
          : `${n} conversations were running: their last turn may be incomplete.`,
      failed: "The backup did not finish",
      cancelled: "The backup was cancelled; no file was left.",
    },

    schedule: {
      section: "Automatic backups",
      enabled: "Back up automatically",
      enabledInfo:
        "The server backs the whole install up into a folder on a schedule, keeping the latest few.",
      suggest: "Your first backup is done. Back up automatically from now on?",
      turnOn: "Turn on",
      dismiss: "Don't suggest again",
      folder: "Folder",
      folderHint:
        "A folder that exists on the computer the server runs on, such as a removable drive or a synced cloud folder.",
      every: "Frequency",
      daily: "Daily",
      weekly: "Weekly",
      everyInfo:
        "Daily runs every day at the time set; weekly runs at that time on the weekday the settings are saved. One missed while the server was not running runs after its next start.",
      at: "Time",
      keep: "Backups to keep",
      keepInfo:
        "Only this install's automatic backups count: after each one, this install's older automatic backups in the folder are deleted, told by their name and what each says it came from. Backups saved there by hand are neither counted nor deleted, and nothing else in the folder is touched.",
      keepInvalid: "A whole number, 1–100",
      secrets: "Include secrets",
      secretsInfo:
        "The passphrase is not stored: the server keeps only a key sealed under it, which encrypts the secrets in each backup. Restoring one of these backups asks for the passphrase; a forgotten passphrase cannot be recovered, and then the secrets are lost — everything else still restores. A new passphrase makes a new key.",
      passphrase: "Passphrase",
      passphraseAgain: "Confirm passphrase",
      passphraseKeep: "Leave empty to keep the current one",
      passphraseNeeded: "Type a passphrase and confirm it",
      save: "Save",
      reset: "Reset",
      saved: "Saved",
      lastSuccess: (when: string): string => `Last backup: ${when}`,
      never: "No backup yet",
      next: (when: string): string => `Next backup: ${when}`,
      nextNow: "The next backup starts shortly",
      running: "Backing up automatically…",
      failed: (reason: string): string => `The last automatic backup failed. ${reason}`,
      failedInRow: (n: number, reason: string): string =>
        `The last ${n} automatic backups failed. ${reason}`,
      cancelled: "The last automatic backup was cancelled; no file was left.",
      notifyTitle: "Automatic backups are failing",
      reasons: {
        folder_missing:
          "The folder is not there: a removable drive may not be connected, or a network folder not mounted.",
        no_space: "The folder's disk does not have enough free space.",
        not_a_folder: "The path is a file, not a folder.",
      } as Record<string, string>,
    },

    restore: {
      section: "Restore from a backup",
      hint: "Replaces this computer's whole data root with a backup; what is there now is moved aside and kept.",
      action: "Restore from a backup…",
      browserHint:
        "Restoring happens on the computer the server runs on: use the desktop app there, or run",
      report: "Last restore",
      reportLine: (when: string, file: string): string => `Restored ${when} from ${file}`,
      dismiss: "Stop showing",
      pausedTitle: "Schedules and messaging bots are not enabled yet",
      pausedSchedules: "Schedules are not enabled yet",
      pausedMessaging: "Messaging bots are not enabled yet",
      pausedHint:
        "The old computer may still be running them. Enable them once it has stopped, so tasks do not run twice and two computers do not fight over one bot account.",
      enableAll: "Enable all",
      enable: "Enable",
      schedules: "Schedules",
      messaging: "Messaging bots",
      enabled: "Enabled",
      todo: "To do",
      missingSecrets: (n: number): string =>
        n === 1
          ? "1 secret was not restored: type it in again"
          : `${n} secrets were not restored: type them in again`,
      machines: (list: string): string => `Set SSH up again for these machines: ${list}`,
      workspacesMissing: (n: number): string =>
        n === 1 ? "1 Workspace was not found" : `${n} Workspaces were not found`,
      conflicts: (n: number): string =>
        n === 1
          ? "1 file could not be written under its name; it is in restored-conflicts/ in the data root"
          : `${n} files could not be written under their names; they are in restored-conflicts/ in the data root`,
      links: (n: number): string =>
        n === 1 ? "1 link could not be made again" : `${n} links could not be made again`,
      externalInside: (n: number): string =>
        n === 1
          ? "1 packed Workspace's place already held files; it is in restored-external/ in the data root"
          : `${n} packed Workspaces' places already held files; they are in restored-external/ in the data root`,
      pluginsPending: "Plugins are reinstalled at the server's next start",
      pluginsFailed: (list: string): string => `These plugins need installing again: ${list}`,
      websites: "Websites need signing in again in the built-in browser",
      runningSessions: (n: number): string =>
        n === 1
          ? "1 conversation was running when the backup was made: its last turn may be incomplete"
          : `${n} conversations were running when the backup was made: their last turn may be incomplete`,
      nothingTodo: "Nothing left to do.",
      aside: "Data before a restore",
      asideHint: "The data roots a restore replaced. They are never deleted automatically.",
      deleteAside: "Delete",
      deleteAsideTitle: "Delete the data from before the restore?",
      deleteAsideBody: (size: string): string =>
        size === ""
          ? "This folder will be deleted permanently. This cannot be undone."
          : `This folder (${size}) will be deleted permanently. This cannot be undone.`,
      sizeUnknown: "Size unknown",
    },

    wizard: {
      title: "Restore from a backup",
      choose: "Choose a backup file…",
      backupFiles: "Backups",
      chooseHint:
        "Choose a PenguinHarness backup (.tar.gz). Until you confirm the replacement you can cancel at any time, and nothing changes.",
      reading: "Reading the backup…",
      summary: "The backup",
      createdAt: "Made",
      source: "From",
      version: "App version",
      versionDiffers: (theirs: string, ours: string): string =>
        `Made by ${theirs}; this computer runs ${ours}. It is brought up to date as it restores.`,
      contents: "Holds",
      size: "Size",
      secrets: "Secrets",
      secretsCarried: "Carried, encrypted",
      secretsNone: "Not carried",
      errors: {
        not_a_backup: "This file is not a PenguinHarness backup, or not a complete one.",
        damaged: "The backup is damaged: a file's checksum does not match. Nothing was changed.",
        format_too_new:
          "A newer PenguinHarness made this backup, and this computer cannot read it. Update this computer, then restore again. Nothing was changed.",
        database_too_new:
          "A newer PenguinHarness made this backup, and this computer cannot read it. Update this computer, then restore again. Nothing was changed.",
        wrong_passphrase: "That passphrase does not open the secrets.",
        passphrase_required:
          "This backup carries secrets: type the passphrase, or skip the secrets.",
        server_holds_root:
          "Another PenguinHarness server is using this data root. Quit it, then restore again. Nothing was changed.",
        restore_busy: "Another restore of this data root is under way.",
        folder_in_use:
          "A program holds the data root or a file in it open, so it cannot be moved aside. Close it and try again. Nothing was changed.",
        server_not_own:
          "A server this app did not start is using the data root, and the app cannot stop it. Quit it, then restore again. Nothing was changed.",
        no_backup_chosen: "Choose the backup to restore first.",
        not_a_shell_step:
          "This version of the desktop app cannot run the restore. Update the app and try again. Nothing was changed.",
      } as Record<string, string>,
      checkUpdates: "Check for updates",
      passphraseTitle: "Passphrase",
      passphraseHint: "The passphrase set when the backup was made.",
      skipSecrets: "Skip the secrets",
      skipSecretsHint: "Everything else restores; type the secrets in again afterwards.",
      mappingTitle: "Where things go",
      mappingHint:
        "This backup comes from other paths. Each Workspace outside the data root has a suggested place on this computer, which you can change. Leave one empty to map it nowhere: its conversations then have no Workspace, as when a folder is deleted.",
      packed: "Packed",
      packedHint:
        "Carried in the backup. If its place already holds files, it goes to restored-external/ in the data root.",
      leaveOut: "Empty: not mapped",
      confirmTitle: "Replace the data",
      confirmInUse: (aside: string): string =>
        `What is here now will be moved to ${aside} and kept. Nothing is deleted.`,
      confirmFresh: "The fresh data this computer started with is moved aside and kept as well.",
      confirmLogout:
        "Everyone is signed out. This window signs itself in again; others sign in with their old user name and password.",
      start: "Start restore",
      progressTitle: "Restoring",
      steps: {
        stopping: "Stopping the server",
        unpack: "Unpacking and checking",
        rewrite: "Putting secrets and paths back",
        replace: "Replacing the data root",
        starting: "Starting the server",
      },
      failed: "The restore did not finish",
      doneTitle: "Restore finished",
      firstRun: "Moving from another computer? Restore everything from a backup.",
      firstRunAction: "Restore from a backup…",
      notNow: "Not now",
    },
  },

  apiErrors: {
    desktop_shell_only: "This is available from the desktop app's own window.",
    backup_running: "A backup is already running.",
    no_backup_running: "No backup is running.",
    folder_not_found: "There is no such folder on the computer the server runs on.",
    passphrase_required: "Including the secrets needs a passphrase.",
    human_required: "This needs a person's sign-in; an Agent's API token cannot do it.",
  },
};

export const S = defineStrings({ zh, en });
