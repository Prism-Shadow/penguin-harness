/**
 * The messages of `penguin backup`, its CLI module's own group: the module hands both languages to
 * the CLI (index.ts), which adds the invocation's to the bundle the command receives.
 */
import type { CliHostMessages } from "@prismshadow/penguin-library-cli/messages";
import type { BackupFormatProblem } from "../format/format.js";
import type { BackupPart, BackupScope, LeftOutReason } from "../types.js";

/** The bundle the backup commands read: the CLI host's, with the backup group. */
export type BackupMessages = CliHostMessages & BackupText;

export interface BackupText {
  backup: {
    desc: string;
    scopeDesc: Record<BackupScope, string>;
    out: string;
    restoreDesc: string;
    restorePart: string;
    restoreFile: string;
    replace: string;
    yes: string;
    parts: Record<BackupPart, string>;
    saved(file: string, size: string): string;
    counts(counts: {
      projects?: number;
      plugins?: number;
      agents?: number;
      sessions?: number;
    }): string;
    leftOutHead: string;
    leftOut(what: string, reason: LeftOutReason): string;
    /** The file a download wrote does not read back whole. */
    incomplete: string;
    problem: Record<BackupFormatProblem, string>;
    madeBy(createdAt: string, version: string, os: string): string;
    newerVersion(version: string): string;
    /** One part's line of the plan. */
    planLine(part: BackupPart, add: number, here: number, skipped: number): string;
    skippedLine(name: string, reason: string): string;
    reasons: Record<string, string>;
    dryRun: string;
    nothingToDo: string;
    progress(part: BackupPart, done: number, total: number): string;
    restored(r: { projects: number; plugins: number; agents: number; sessions: number }): string;
    replacedLine(projects: number, agents: number): string;
    alreadyHere(sessions: number): string;
    todoHead: string;
    todoKeys(project: string, keys: readonly string[]): string;
    todoWorkspace(project: string): string;
    todoVault(agent: string, keys: readonly string[]): string;
    todoSchedules(agent: string, count: number): string;
    archivedNote: string;
    failuresHead: string;
    failureLine(name: string, message: string): string;
    stopped: string;
    humanRequired(): string;
    unavailable(): string;
    errorLine(code: string, message: string): string;
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const backupEn: BackupText = {
  backup: {
    desc: "Back up Projects, the plugin list, Agents or conversations into a file, and restore one",
    scopeDesc: {
      projects: "Back up each Project's models and settings (no API keys)",
      plugins: "Back up which plugins are installed and which Project uses each",
      "agent-state":
        "Back up each Agent's State: instructions, Skills, memory, apps, scheduled tasks",
      traces: "Back up the record of every conversation",
      all: "Back up all four parts into one file",
    },
    out: "a folder to save the backup in, or a file ending .tar.gz (default: this folder)",
    restoreDesc:
      "Restore a part (projects, plugins, agent-state, traces) or all of a backup file on this server",
    restorePart: "projects, plugins, agent-state, traces or all",
    restoreFile: "the backup file (.tar.gz)",
    replace: "replace Projects and Agents that are already here (kept otherwise)",
    yes: "restore; without it, only show what would happen",
    parts: {
      projects: "Projects",
      plugins: "Plugins",
      "agent-state": "Agents",
      traces: "Conversations",
    },
    saved: (file, size) => `Saved ${file} (${size})`,
    counts: (c) =>
      [
        c.projects !== undefined ? plural(c.projects, "Project", "Projects") : "",
        c.plugins !== undefined ? plural(c.plugins, "plugin", "plugins") : "",
        c.agents !== undefined ? plural(c.agents, "Agent", "Agents") : "",
        c.sessions !== undefined ? plural(c.sessions, "conversation", "conversations") : "",
      ]
        .filter((s) => s !== "")
        .join(", "),
    leftOutHead: "Left out:",
    leftOut: (what, reason) =>
      `  ${what}: ${
        reason === "too_large"
          ? "past an Agent package's caps (64 MB zipped, 512 MB unpacked, 20,000 files)"
          : reason === "config_unreadable"
            ? "its config file cannot be read"
            : "it could not be read"
      }`,
    incomplete:
      "The download did not finish: the file was removed. Try again; the server's log says why.",
    problem: {
      not_a_backup: "This file is not a PenguinHarness backup.",
      damaged: "This backup is damaged or incomplete; nothing was restored.",
      format_too_new: "This backup was made by a newer version. Update PenguinHarness first.",
      part_missing: "This backup does not contain that part.",
    },
    madeBy: (at, version, os) => `Made on ${at} by PenguinHarness ${version} on ${os}.`,
    newerVersion: (version) =>
      `It was made by a newer version (${version}); each item is checked as it is restored.`,
    planLine: (part, add, here, skipped) =>
      `${backupEn.backup.parts[part]}: ${add} to restore${here > 0 ? `, ${here} already here` : ""}${
        skipped > 0 ? `, ${skipped} skipped` : ""
      }`,
    skippedLine: (name, reason) => `  ${name}: ${reason}`,
    reasons: {
      present: "already here",
      other_owner: "a member's Project: its owner creates it first",
      invalid_id: "its id cannot be created here",
      other_version: "another version is installed here",
      needs_file: "installed from a file: install it again from your file",
      linked: "a linked folder: link it again on this computer",
      projects_missing: "none of its Projects is here",
      project_missing: "its Project is not here",
      agent_missing: "its Agent is not here",
      system_agent: "the system Agent is never replaced",
      skipped: "skipped",
    },
    dryRun:
      "Nothing was changed. Run again with --yes to restore (add --replace to replace what is already here).",
    nothingToDo: "Nothing in this backup needs restoring here.",
    progress: (part, done, total) => `${backupEn.backup.parts[part]} ${done} / ${total}`,
    restored: (r) =>
      `Restored ${[
        plural(r.projects, "Project", "Projects"),
        plural(r.plugins, "plugin", "plugins"),
        plural(r.agents, "Agent", "Agents"),
        plural(r.sessions, "conversation", "conversations"),
      ].join(", ")}.`,
    replacedLine: (projects, agents) =>
      `Replaced ${plural(projects, "Project", "Projects")} and ${plural(agents, "Agent", "Agents")}.`,
    alreadyHere: (n) => `${plural(n, "conversation was", "conversations were")} already here.`,
    todoHead: "Left to do:",
    todoKeys: (project, keys) => `  ${project}: enter API keys for ${keys.join(", ")}`,
    todoWorkspace: (project) => `  ${project}: choose the default Workspace again`,
    todoVault: (agent, keys) => `  ${agent}: enter the vault values of ${keys.join(", ")}`,
    todoSchedules: (agent, n) =>
      `  ${agent}: ${plural(n, "scheduled task is", "scheduled tasks are")} switched off; turn on the ones this computer should run`,
    archivedNote: "Restored conversations are in Archived chats.",
    failuresHead: "Not restored:",
    failureLine: (name, message) => `  ${name}: ${message}`,
    stopped: "Stopped. What was restored stays; running the restore again skips it.",
    humanRequired: () =>
      "Backing up and restoring takes a person's sign-in: run `penguin auth login` first, or use Settings › Storage & backup.",
    unavailable: () =>
      "Backup is not available on this server: no Project lists the backup plugin, or an admin stopped it.",
    errorLine: (code, message) => `error: ${code}: ${message}`,
  },
};

const pluralZh = (n: number, unit: string) => `${n} ${unit}`;

export const backupZh: BackupText = {
  backup: {
    desc: "把 Project、插件列表、Agent 或对话记录备份成文件，或从备份恢复",
    scopeDesc: {
      projects: "备份每个 Project 的模型与设置（不含 API key）",
      plugins: "备份装了哪些插件、各由哪个 Project 使用",
      "agent-state": "备份每个 Agent 的 State：指令、Skill、记忆、应用与定时任务",
      traces: "备份全部对话记录",
      all: "把四部分备份到一个文件",
    },
    out: "保存备份的文件夹，或以 .tar.gz 结尾的文件名（默认：当前文件夹）",
    restoreDesc:
      "在这台服务器上恢复备份文件中的一部分（projects、plugins、agent-state、traces）或全部",
    restorePart: "projects、plugins、agent-state、traces 或 all",
    restoreFile: "备份文件（.tar.gz）",
    replace: "替换本机已有的 Project 与 Agent（默认保留）",
    yes: "执行恢复；不加时只显示将要发生什么",
    parts: {
      projects: "Project",
      plugins: "插件",
      "agent-state": "Agent",
      traces: "对话",
    },
    saved: (file, size) => `已保存 ${file}（${size}）`,
    counts: (c) =>
      [
        c.projects !== undefined ? pluralZh(c.projects, "个 Project") : "",
        c.plugins !== undefined ? pluralZh(c.plugins, "个插件") : "",
        c.agents !== undefined ? pluralZh(c.agents, "个 Agent") : "",
        c.sessions !== undefined ? pluralZh(c.sessions, "条对话") : "",
      ]
        .filter((s) => s !== "")
        .join("，"),
    leftOutHead: "未包含：",
    leftOut: (what, reason) =>
      `  ${what}：${
        reason === "too_large"
          ? "超出 Agent 包的上限（压缩后 64 MB、解压后 512 MB、20,000 个文件）"
          : reason === "config_unreadable"
            ? "配置文件无法读取"
            : "无法读取"
      }`,
    incomplete: "下载没有完成，文件已删除。请重试；原因见服务端日志。",
    problem: {
      not_a_backup: "这个文件不是 PenguinHarness 的备份。",
      damaged: "这个备份已损坏或不完整，没有恢复任何内容。",
      format_too_new: "这个备份由更新的版本制作，请先更新 PenguinHarness。",
      part_missing: "这个备份不包含这一部分。",
    },
    madeBy: (at, version, os) => `由 ${os} 上的 PenguinHarness ${version} 于 ${at} 制作。`,
    newerVersion: (version) => `制作它的版本（${version}）比本机新；每一项在恢复时都会校验。`,
    planLine: (part, add, here, skipped) =>
      `${backupZh.backup.parts[part]}：待恢复 ${add}${here > 0 ? `，本机已有 ${here}` : ""}${
        skipped > 0 ? `，跳过 ${skipped}` : ""
      }`,
    skippedLine: (name, reason) => `  ${name}：${reason}`,
    reasons: {
      present: "本机已有",
      other_owner: "成员的 Project：需由其所有者先创建",
      invalid_id: "这个 id 无法在本机创建",
      other_version: "本机装的是另一个版本",
      needs_file: "从文件安装：请用原文件重新安装",
      linked: "链接的文件夹：请在这台电脑上重新链接",
      projects_missing: "它所属的 Project 都不在本机",
      project_missing: "所属 Project 不在本机",
      agent_missing: "所属 Agent 不在本机",
      system_agent: "系统 Agent 不会被替换",
      skipped: "已跳过",
    },
    dryRun: "没有做任何改动。加 --yes 再运行一次即可恢复（加 --replace 会替换本机已有的内容）。",
    nothingToDo: "这个备份里没有需要在本机恢复的内容。",
    progress: (part, done, total) => `${backupZh.backup.parts[part]} ${done} / ${total}`,
    restored: (r) =>
      `已恢复 ${[
        pluralZh(r.projects, "个 Project"),
        pluralZh(r.plugins, "个插件"),
        pluralZh(r.agents, "个 Agent"),
        pluralZh(r.sessions, "条对话"),
      ].join("、")}。`,
    replacedLine: (projects, agents) => `已替换 ${projects} 个 Project、${agents} 个 Agent。`,
    alreadyHere: (n) => `${n} 条对话本机已有。`,
    todoHead: "待处理：",
    todoKeys: (project, keys) => `  ${project}：为 ${keys.join("、")} 填写 API key`,
    todoWorkspace: (project) => `  ${project}：重新选择默认 Workspace`,
    todoVault: (agent, keys) => `  ${agent}：重新填写 Vault 中 ${keys.join("、")} 的值`,
    todoSchedules: (agent, n) => `  ${agent}：${n} 个定时任务已关闭，请打开这台电脑应运行的任务`,
    archivedNote: "恢复的对话在「已归档对话」中。",
    failuresHead: "未能恢复：",
    failureLine: (name, message) => `  ${name}：${message}`,
    stopped: "已停止。已恢复的内容保留；再次恢复会跳过它们。",
    humanRequired: () =>
      "备份与恢复需要本人登录：先运行 `penguin auth login`，或使用 设置 › 存储与备份。",
    unavailable: () =>
      "本服务器未启用备份与迁移：没有 Project 列出 backup 插件，或管理员已将其停用。",
    errorLine: (code, message) => `error: ${code}: ${message}`,
  },
};
