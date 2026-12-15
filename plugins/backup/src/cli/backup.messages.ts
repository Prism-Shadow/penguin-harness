/**
 * The messages of `penguin backup`, its CLI module's own group: the module hands both languages to
 * the CLI (index.ts), which adds the invocation's to the bundle the command receives.
 */
import type { CliHostMessages } from "@prismshadow/penguin-library-cli/messages";
import type { RestoreText } from "./restore.messages.js";

/** The bundle the backup commands read: the CLI host's, with the backup and restore groups. */
export type BackupMessages = CliHostMessages & BackupText & RestoreText;

export interface BackupText {
  backup: {
    desc: string;
    out: string;
    secrets: string;
    passphraseFile: string;
    includeWorkspace: string;
    includeLogs: string;
    root: string;
    verifyDesc: string;
    file: string;
    /** What is about to be packed. */
    measured(projects: number, agents: number, sessions: number, size: string): string;
    /** The Workspaces outside the data root the data names, and how to include each. */
    outsideHead: string;
    outsideLine(path: string, size: string | null, included: boolean): string;
    outsideHint: string;
    noSecrets(places: number): string;
    passphrasePrompt: string;
    passphraseAgain: string;
    passphraseMismatch: string;
    passphraseEmpty: string;
    /** --secrets with no terminal to ask in. */
    passphraseNeeded: string;
    progress(percent: number, read: string, total: string): string;
    done(file: string, size: string, seconds: number): string;
    /** Names left out because no system could restore them. */
    skipped(names: readonly string[]): string;
    verifyOk(file: string, files: number, size: string): string;
    verifySummary(createdAt: string, os: string, version: string, secrets: boolean): string;
    verifyProblems(problems: readonly string[]): string;
    error(code: string, message: string): string;
    /** `penguin backup schedule`. */
    schedule: {
      desc: string;
      statusDesc: string;
      setDesc: string;
      offDesc: string;
      folderOpt: string;
      everyOpt: string;
      atOpt: string;
      keepOpt: string;
      secretsOpt: string;
      everyInvalid(raw: string): string;
      atInvalid(raw: string): string;
      keepInvalid(raw: string): string;
      off: string;
      on(every: "daily" | "weekly", at: string, keep: number, secrets: boolean): string;
      folder(dir: string): string;
      lastSuccess(when: string, file: string, size: string): string;
      lastFailed(failures: number, reason: string): string;
      running: string;
      next(when: string): string;
      humanRequired: string;
      unavailable: string;
    };
  };
}

const MAX_LISTED = 10;

function listed(items: readonly string[], more: (n: number) => string): string {
  const shown = items.slice(0, MAX_LISTED).map((s) => `  ${s}`);
  if (items.length > MAX_LISTED) shown.push(`  ${more(items.length - MAX_LISTED)}`);
  return shown.join("\n");
}

export const backupEn: BackupText = {
  backup: {
    desc: "Back up this whole data root into one file, and restore one here or on another computer",
    out: "a folder to save the backup in (under a dated name), or a file ending .tar.gz (default: this folder)",
    secrets:
      "carry the API keys, vaults, bot credentials and SSH passwords, encrypted under a passphrase you type",
    passphraseFile: "read the passphrase from this file (or set PENGUIN_BACKUP_PASSPHRASE)",
    includeWorkspace: "also pack this Workspace outside the data root (repeatable)",
    includeLogs: "also pack the server's logs",
    root: "the data root to back up (default: this computer's)",
    verifyDesc: "Check a backup file: its summary and every file's checksum, restoring nothing",
    file: "the backup file",
    measured: (projects, agents, sessions, size) =>
      `Backing up ${projects} Project(s), ${agents} Agent(s), ${sessions} conversation(s): about ${size}.`,
    outsideHead:
      "Workspaces outside the data root (not in the backup unless named with --include-workspace):",
    outsideLine: (p, size, included) =>
      `  ${included ? "[x]" : "[ ]"} ${p}${size === null ? " (not on this computer)" : ` (${size})`}`,
    outsideHint:
      "Their conversations are in the backup either way; only the files in these folders are not.",
    noSecrets: (n) =>
      n === 0
        ? "No secrets found to leave out."
        : `Without --secrets, ${n} secret(s) (API keys, vaults, bot credentials, SSH passwords) are left out; type them in again after restoring.`,
    passphrasePrompt: "Passphrase for the secrets: ",
    passphraseAgain: "Type it again: ",
    passphraseMismatch: "The two passphrases differ.",
    passphraseEmpty: "The passphrase cannot be empty.",
    passphraseNeeded:
      "--secrets needs a passphrase: give --passphrase-file or set PENGUIN_BACKUP_PASSPHRASE (there is no terminal to ask in).",
    progress: (percent, read, total) => `Backing up… ${percent}% (${read} of about ${total})`,
    done: (file, size, seconds) => `Backup saved: ${file} (${size}, ${seconds} s)`,
    skipped: (names) =>
      `Left out, because their names cannot be restored on every system:\n${listed(names, (n) => `…and ${n} more`)}`,
    verifyOk: (file, files, size) => `${file}: intact (${files} files, ${size}).`,
    verifySummary: (createdAt, os, version, secrets) =>
      `Made ${createdAt} on ${os} by PenguinHarness ${version}; secrets ${secrets ? "encrypted inside" : "not included"}.`,
    verifyProblems: (problems) =>
      `The backup is damaged:\n${listed(problems, (n) => `…and ${n} more`)}`,
    error: (code, message) => `error: ${code}: ${message}`,
    schedule: {
      desc: "Automatic backups, which the server makes on a schedule (off until set)",
      statusDesc: "Show automatic backups' settings, the last one and the next",
      setDesc: "Turn automatic backups on, with these settings",
      offDesc: "Turn automatic backups off (their settings are kept)",
      folderOpt: "the folder on the server's computer to save them in; it must exist",
      everyOpt: "how often: daily or weekly (weekly runs on today's weekday)",
      atOpt: "the time of day on the server's clock (default: as saved, 12:00 at first)",
      keepOpt:
        "how many of this install's backups the folder keeps, 1–100 (default: as saved, 7 at first)",
      secretsOpt:
        "carry the secrets, encrypted to a key a passphrase you type opens; the passphrase is not stored",
      everyInvalid: (raw) => `--every must be daily or weekly, got "${raw}".`,
      atInvalid: (raw) => `--at must be a time of day, HH:MM, got "${raw}".`,
      keepInvalid: (raw) => `--keep must be a whole number between 1 and 100, got "${raw}".`,
      off: "Automatic backups are off.",
      on: (every, at, keep, secrets) =>
        `Automatic backups are on: ${every === "daily" ? "every day" : "every week"} at ${at}, keeping ${keep}, ${secrets ? "with the secrets, encrypted" : "without the secrets"}.`,
      folder: (dir) => `Folder: ${dir}`,
      lastSuccess: (when, file, size) => `Last backup: ${when}, ${file} (${size})`,
      lastFailed: (failures, reason) =>
        `The last one failed${failures > 1 ? ` (${failures} in a row)` : ""}: ${reason}`,
      running: "One is running now.",
      next: (when) => `Next: ${when}`,
      humanRequired:
        "Changing automatic backups takes a person's sign-in: run `penguin auth login` first, or change them in Settings › Backup & move.",
      unavailable: "This server does not run the backup plugin's module.",
    },
  },
};

export const backupZh: BackupText = {
  backup: {
    desc: "把整个数据根目录备份成一个文件，或在本机、另一台电脑上从备份恢复",
    out: "保存备份的文件夹（文件名带日期），或以 .tar.gz 结尾的文件（默认：当前文件夹）",
    secrets: "带上 API key、vault、机器人凭据与 SSH 密码，以你输入的口令加密",
    passphraseFile: "从这个文件读取口令（或设置 PENGUIN_BACKUP_PASSPHRASE）",
    includeWorkspace: "同时打包这个数据根目录之外的 Workspace（可重复）",
    includeLogs: "同时打包服务端日志",
    root: "要备份的数据根目录（默认：本机的）",
    verifyDesc: "检查备份文件：摘要与每个文件的校验和，不恢复任何内容",
    file: "备份文件",
    measured: (projects, agents, sessions, size) =>
      `正在备份 ${projects} 个 Project、${agents} 个 Agent、${sessions} 个对话，约 ${size}。`,
    outsideHead: "数据根目录之外的 Workspace（除非用 --include-workspace 指明，否则不在备份中）：",
    outsideLine: (p, size, included) =>
      `  ${included ? "[x]" : "[ ]"} ${p}${size === null ? "（本机上不存在）" : `（${size}）`}`,
    outsideHint: "这些对话本身都在备份中，只是这些文件夹里的文件不在。",
    noSecrets: (n) =>
      n === 0
        ? "没有需要排除的密钥。"
        : `未加 --secrets，${n} 项密钥（API key、vault、机器人凭据、SSH 密码）不随备份；恢复后需重新填写。`,
    passphrasePrompt: "密钥的口令：",
    passphraseAgain: "再输入一次：",
    passphraseMismatch: "两次输入的口令不一致。",
    passphraseEmpty: "口令不能为空。",
    passphraseNeeded:
      "--secrets 需要口令：请用 --passphrase-file 或设置 PENGUIN_BACKUP_PASSPHRASE（当前没有可以输入口令的终端）。",
    progress: (percent, read, total) => `正在备份… ${percent}%（${read} / 约 ${total}）`,
    done: (file, size, seconds) => `备份已保存：${file}（${size}，${seconds} 秒）`,
    skipped: (names) =>
      `以下条目的名称无法在所有系统上恢复，已排除：\n${listed(names, (n) => `…另有 ${n} 项`)}`,
    verifyOk: (file, files, size) => `${file}：完好（${files} 个文件，${size}）。`,
    verifySummary: (createdAt, os, version, secrets) =>
      `${createdAt} 在 ${os} 上由 PenguinHarness ${version} 生成；密钥${secrets ? "已加密包含" : "未包含"}。`,
    verifyProblems: (problems) => `备份已损坏：\n${listed(problems, (n) => `…另有 ${n} 项`)}`,
    error: (code, message) => `error: ${code}: ${message}`,
    schedule: {
      desc: "自动备份：由服务端按计划进行（设置之前不开启）",
      statusDesc: "查看自动备份的设置、上一次与下一次",
      setDesc: "按这些设置开启自动备份",
      offDesc: "关闭自动备份（保留其设置）",
      folderOpt: "服务端所在电脑上保存备份的文件夹，须已存在",
      everyOpt: "频率：daily（每天）或 weekly（每周，在今天这个星期几）",
      atOpt: "服务端时钟上的时刻（默认：已保存的值，首次为 12:00）",
      keepOpt: "文件夹中保留本安装的备份份数，1–100（默认：已保存的值，首次为 7）",
      secretsOpt: "带上密钥，以你输入的口令能打开的密钥加密；口令不保存",
      everyInvalid: (raw) => `--every 应为 daily 或 weekly，收到的是「${raw}」。`,
      atInvalid: (raw) => `--at 应为 HH:MM 格式的时刻，收到的是「${raw}」。`,
      keepInvalid: (raw) => `--keep 应为 1 到 100 之间的整数，收到的是「${raw}」。`,
      off: "自动备份已关闭。",
      on: (every, at, keep, secrets) =>
        `自动备份已开启：${every === "daily" ? "每天" : "每周"} ${at}，保留 ${keep} 份，${secrets ? "密钥加密随包" : "不带密钥"}。`,
      folder: (dir) => `文件夹：${dir}`,
      lastSuccess: (when, file, size) => `上次备份：${when}，${file}（${size}）`,
      lastFailed: (failures, reason) =>
        `最近一次失败${failures > 1 ? `（连续 ${failures} 次）` : ""}：${reason}`,
      running: "正在进行一次自动备份。",
      next: (when) => `下次：${when}`,
      humanRequired:
        "修改自动备份需要本人登录：先运行 `penguin auth login`，或者在 设置 › 备份与迁移 中修改。",
      unavailable: "本服务器没有运行 backup 插件的模块。",
    },
  },
};
