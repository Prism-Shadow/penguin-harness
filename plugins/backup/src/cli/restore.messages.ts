/**
 * The messages of `penguin backup restore` (restore.ts): a group of the backup CLI module's own
 * messages (backup.messages.ts), named apart from the CLI host's groups.
 */

export interface RestoreText {
  backupRestore: {
    desc: string;
    file: string;
    root: string;
    map: string;
    passphraseFile: string;
    noSecrets: string;
    dryRun: string;
    yes: string;
    /** The summary's first lines: when and where the backup was made, and what it holds. */
    summary(p: {
      createdAt: string;
      os: string;
      version: string;
      projects: number;
      agents: number;
      sessions: number;
      size: string;
      secrets: boolean;
    }): string;
    versionDiffers(backup: string, here: string): string;
    /** The heading of the path mapping. */
    workspacesHead: string;
    /** One Workspace's line: where it goes, or that it is left out. */
    workspaceLine(from: string, to: string | null, packed: boolean): string;
    /** The data root holds conversations: it is moved aside and kept. */
    replaceInUse(root: string, aside: string): string;
    /** The data root holds only what a first start makes: moved aside all the same. */
    replaceFresh(root: string, aside: string): string;
    intoEmpty(root: string): string;
    dryRunDone: string;
    confirm: string;
    /** Refused without a terminal to confirm on, and without --yes. */
    needsYes: string;
    cancelled: string;
    passphrasePrompt: string;
    passphraseNeeded: string;
    wrongPassphraseRetry: string;
    progress(step: string, percent: number | null): string;
    steps: Record<"unpack" | "secrets" | "paths" | "external" | "report" | "replace", string>;
    done(root: string): string;
    restoredCounts(projects: number, agents: number, sessions: number): string;
    keptAside(aside: string): string;
    todoHead: string;
    secretsSkipped(places: string[]): string;
    machines(names: string[]): string;
    workspacesMissing(paths: string[]): string;
    externalKept(from: string, to: string): string;
    conflicts(count: number, dir: string): string;
    links(count: number): string;
    pluginsReinstall: string;
    paused: string;
    signInAgain: string;
    runningSessions(count: number): string;
    error(code: string, message: string): string;
    badMap(value: string): string;
  };
}

/** The English half. */
export const restoreEn: RestoreText = {
  backupRestore: {
    desc: "Restore a backup made by `penguin backup` or the Settings page, replacing this data root (the server must be stopped; what is here now is moved aside and kept)",
    file: "the backup file (.tar.gz)",
    root: "the data root to replace (default: this computer's)",
    map: "where a Workspace outside the data root goes on this computer, as <old path>=<new path>; <old path>= leaves it out (repeatable)",
    passphraseFile:
      "read the passphrase of the backup's secrets from this file (or set PENGUIN_BACKUP_PASSPHRASE)",
    noSecrets: "restore without the backup's secrets; type them in again afterwards",
    dryRun: "only show what would happen; write nothing",
    yes: "do not ask before replacing the data root",
    summary: (p) =>
      `Backup of ${p.createdAt}, made on ${p.os} by PenguinHarness ${p.version} (${p.size})\n` +
      `  ${p.projects} Project(s), ${p.agents} Agent(s), ${p.sessions} conversation(s); ` +
      (p.secrets ? "secrets included (encrypted)" : "no secrets"),
    versionDiffers: (backup, here) =>
      `  Made by version ${backup}; this is ${here}. It is restored and brought up to date at the next start.`,
    workspacesHead: "Workspaces outside the data root:",
    workspaceLine: (from, to, packed) =>
      `  ${from} → ${to ?? "(left out)"}${packed ? "  [files in the backup]" : ""}`,
    replaceInUse: (root, aside) =>
      `The data root ${root} holds conversations. It will be moved to ${aside} and kept, not deleted.`,
    replaceFresh: (root, aside) =>
      `The data root ${root} holds no conversations yet. It is moved to ${aside} and kept all the same.`,
    intoEmpty: (root) => `The backup will be restored into ${root}.`,
    dryRunDone: "Dry run: nothing was written.",
    confirm: "Replace the data root with this backup? [y/N] ",
    needsYes:
      "The data root holds conversations; confirm on a terminal, or pass --yes to replace it.",
    cancelled: "Nothing was changed.",
    passphrasePrompt: "Passphrase of the backup's secrets: ",
    passphraseNeeded:
      "The backup's secrets need their passphrase and none was given: pass --passphrase-file, set PENGUIN_BACKUP_PASSPHRASE, or pass --no-secrets to restore without them. Nothing was changed.",
    wrongPassphraseRetry: "That passphrase does not open the secrets. Try again.",
    progress: (step, percent) => `${step}${percent === null ? "" : ` ${percent}%`}`,
    steps: {
      unpack: "Unpacking",
      secrets: "Putting the secrets back",
      paths: "Moving recorded paths",
      external: "Placing Workspaces",
      report: "Writing the report",
      replace: "Replacing the data root",
    },
    done: (root) => `Restored into ${root}.`,
    restoredCounts: (projects, agents, sessions) =>
      `  ${projects} Project(s), ${agents} Agent(s), ${sessions} conversation(s)`,
    keptAside: (aside) => `  What was here before is kept in ${aside}.`,
    todoHead: "Still to do:",
    secretsSkipped: (places) =>
      `  The secrets were not restored; type them in again (${places.length}):\n` +
      places.map((p) => `    ${p}`).join("\n"),
    machines: (names) =>
      `  Connected machines reach their hosts over SSH from this computer: set up SSH for ${names.join(", ")} again.`,
    workspacesMissing: (paths) =>
      `  These Workspaces were not found here; their conversations open without them:\n` +
      paths.map((p) => `    ${p}`).join("\n"),
    externalKept: (from, to) =>
      `  The files of ${from} were kept in ${to}: the place given was taken or not set.`,
    conflicts: (count, dir) =>
      `  ${count} files have names this disk cannot hold; they are kept in ${dir} (see its index.json).`,
    links: (count) => `  ${count} links inside the data root could not be made again.`,
    pluginsReinstall:
      "  The backup came from another system or processor: the plugins are reinstalled when the server starts.",
    paused:
      "  Schedules and messaging bots are paused, in case the old computer still runs them: enable them in Settings › Backup & move.",
    signInAgain:
      "  Everyone signs in again with the same name and password; websites in the built-in browser need signing in again too.",
    runningSessions: (count) =>
      `  ${count} conversation(s) were running when the backup was made: their last turn may be incomplete.`,
    error: (code, message) => `error: ${code}: ${message}`,
    badMap: (value) => `--map takes <old path>=<new path>: ${value}`,
  },
};

/** The Chinese half. */
export const restoreZh: RestoreText = {
  backupRestore: {
    desc: "从 `penguin backup` 或设置页做的备份恢复，替换本机的数据根目录（须先停止服务；现有数据会挪到旁边保留）",
    file: "备份文件（.tar.gz）",
    root: "要替换的数据根目录（默认：本机的）",
    map: "数据根之外的 Workspace 在本机的新位置，写作 <旧路径>=<新路径>；<旧路径>= 表示不对应（可重复）",
    passphraseFile: "从该文件读取备份密钥段的口令（或设置 PENGUIN_BACKUP_PASSPHRASE）",
    noSecrets: "不恢复备份中的密钥，之后再手工填写",
    dryRun: "只显示将会发生什么，不写入任何文件",
    yes: "替换数据根目录前不再询问",
    summary: (p) =>
      `${p.createdAt} 的备份，由 ${p.os} 上的 PenguinHarness ${p.version} 制作（${p.size}）\n` +
      `  ${p.projects} 个 Project、${p.agents} 个 Agent、${p.sessions} 个对话；` +
      (p.secrets ? "带密钥（已加密）" : "不带密钥"),
    versionDiffers: (backup, here) =>
      `  由 ${backup} 版本制作，本机为 ${here}。照常恢复，下次启动时升级到当前格式。`,
    workspacesHead: "数据根之外的 Workspace：",
    workspaceLine: (from, to, packed) =>
      `  ${from} → ${to ?? "（不对应）"}${packed ? "  [备份中带有文件]" : ""}`,
    replaceInUse: (root, aside) =>
      `数据根目录 ${root} 中已有对话，将移到 ${aside} 保留，不会删除。`,
    replaceFresh: (root, aside) => `数据根目录 ${root} 中还没有对话，同样移到 ${aside} 保留。`,
    intoEmpty: (root) => `备份将恢复到 ${root}。`,
    dryRunDone: "试运行：没有写入任何文件。",
    confirm: "用这个备份替换数据根目录？[y/N] ",
    needsYes: "数据根目录中已有对话：请在终端上确认，或加 --yes 直接替换。",
    cancelled: "没有做任何改动。",
    passphrasePrompt: "备份密钥段的口令：",
    passphraseNeeded:
      "备份的密钥段需要口令，但未提供：请用 --passphrase-file、设置 PENGUIN_BACKUP_PASSPHRASE，或加 --no-secrets 不带密钥恢复。未做任何改动。",
    wrongPassphraseRetry: "口令打不开密钥段，请重试。",
    progress: (step, percent) => `${step}${percent === null ? "" : ` ${percent}%`}`,
    steps: {
      unpack: "解包",
      secrets: "填回密钥",
      paths: "改写记录的路径",
      external: "放置 Workspace",
      report: "写恢复报告",
      replace: "替换数据根目录",
    },
    done: (root) => `已恢复到 ${root}。`,
    restoredCounts: (projects, agents, sessions) =>
      `  ${projects} 个 Project、${agents} 个 Agent、${sessions} 个对话`,
    keptAside: (aside) => `  原有数据保留在 ${aside}。`,
    todoHead: "还需处理：",
    secretsSkipped: (places) =>
      `  没有恢复密钥，请重新填写（${places.length} 处）：\n` +
      places.map((p) => `    ${p}`).join("\n"),
    machines: (names) => `  已连接的机器经本机的 SSH 连接：请为 ${names.join("、")} 重新配置 SSH。`,
    workspacesMissing: (paths) =>
      `  以下 Workspace 在本机不存在，相关对话打开时没有 Workspace：\n` +
      paths.map((p) => `    ${p}`).join("\n"),
    externalKept: (from, to) => `  ${from} 的文件保留在 ${to}：指定的位置已有内容或未指定。`,
    conflicts: (count, dir) =>
      `  ${count} 个文件的名字本机磁盘无法保存，已放在 ${dir}（见其中的 index.json）。`,
    links: (count) => `  数据根内有 ${count} 个链接未能重建。`,
    pluginsReinstall: "  备份来自不同的系统或处理器架构：服务端启动时会重新安装插件。",
    paused: "  为防旧电脑仍在运行，定时任务与消息机器人已暂停：请在 设置 › 备份与迁移 中启用。",
    signInAgain: "  所有人需用原来的用户名和密码重新登录一次；内置浏览器中的网站也需重新登录。",
    runningSessions: (count) => `  备份时有 ${count} 个对话正在运行，它们的最后一轮可能不完整。`,
    error: (code, message) => `error: ${code}: ${message}`,
    badMap: (value) => `--map 的写法是 <旧路径>=<新路径>：${value}`,
  },
};
