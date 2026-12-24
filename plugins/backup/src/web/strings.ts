/**
 * The backup plugin's UI copy: its own zh and en tables, outside the app dictionaries. Read as `S`
 * inside this folder: the face's live view (`defineStrings` in @prismshadow/penguin-web-plugin)
 * answers from the table of the language on screen, so components keep reading `S.backup.*` at
 * render time and a language switch still reaches them. A new string is added here, to both
 * tables, and nowhere else — `en` is typed by `zh`, so a key missing from it is a type error.
 */
import { defineStrings } from "@prismshadow/penguin-web-plugin";
import type { BackupFormatProblem } from "../format/format";
import type { BackupPart } from "../types";

const zh = {
  /** The backup part of Settings › Storage & backup (this folder). */
  backup: {
    /** The part's name in the lists and over its card. */
    title: "备份",
    /** Under the heading: whose data it is. */
    scope: "对本服务端的所有用户",
    info: "把选定的部分备份成一个文件，在本机或另一台电脑上恢复。",
    /** The tiles' accessible name. */
    partsLabel: "要备份的部分",
    rows: {
      projects: { title: "Project", hint: "模型与设置，不含 API key。" },
      plugins: { title: "插件列表", hint: "恢复时重新下载插件。" },
      "agent-state": {
        title: "Agent",
        hint: "指令、Skill、记忆与应用，不含 Vault 的值。",
      },
      traces: { title: "对话记录", hint: "恢复后放进「已归档对话」。" },
    } satisfies Record<BackupPart, { title: string; hint: string }>,
    notIn: "账号、密钥、消息机器人、用量记录和工作区里的文件不在备份里。",
    keepSafe:
      "备份文件里有对话内容，请像对待对话本身一样妥善保管。恢复时，本机已有的内容默认保留。",
    backUpAll: "备份全部",
    backUpSome: (n: number): string => (n === 0 ? "备份所选" : `备份所选 ${n} 项`),
    restore: "从文件恢复…",
    /** The card's line for its last backup: the same download the download panel lists. */
    backupLine: {
      packing: (size: string | null): string => (size === null ? "正在打包…" : `正在打包… ${size}`),
      done: (name: string, size: string): string => `已备份为 ${name}（${size}）`,
      showInFolder: "在文件夹中显示",
      failed: (reason: string): string => `备份失败：${reason}`,
      retry: "重试",
    },
    /** The parts by name, in the plan and the progress line. */
    parts: {
      projects: "Project",
      plugins: "插件",
      "agent-state": "Agent",
      traces: "对话",
    } satisfies Record<BackupPart, string>,
    dialog: {
      title: "从文件恢复",
      checking: "正在检查文件…",
      problem: {
        not_a_backup: "这个文件不是 PenguinHarness 的备份。",
        damaged: "这个备份已损坏或不完整，无法恢复。",
        format_too_new: "这个备份由更新的版本制作，请先更新 PenguinHarness。",
        part_missing: "这个备份不包含这一部分。",
      } satisfies Record<BackupFormatProblem, string>,
      readFailed: (reason: string): string => `无法读取这个备份：${reason}`,
      madeBy: (date: string, version: string, os: string): string =>
        `由 ${os} 上的 PenguinHarness ${version} 于 ${date} 制作。`,
      newer: (version: string): string =>
        `制作它的版本（${version}）比本机新；每一项在恢复时都会校验。`,
      planLine: (part: string, add: number, here: number, skipped: number): string =>
        [
          `${part}：待恢复 ${add}`,
          here > 0 ? `本机已有 ${here}` : "",
          skipped > 0 ? `跳过 ${skipped}` : "",
        ]
          .filter((s) => s !== "")
          .join("，"),
      /** A part of the file that is not ticked. */
      leftAlone: (part: string): string => `${part}：不恢复`,
      leftOut: (n: number): string => `备份时有 ${n} 项未能包含（超出 Agent 包上限或无法读取）。`,
      reasons: {
        present: "本机已有",
        other_owner: "成员的 Project，需由其所有者先创建",
        invalid_id: "这个 id 无法在本机创建",
        other_version: "本机装的是另一个版本",
        needs_file: "从文件安装，请用原文件重新安装",
        linked: "链接的文件夹，请在这台电脑上重新链接",
        projects_missing: "它所属的 Project 都不在本机",
        project_missing: "所属 Project 不在本机",
        agent_missing: "所属 Agent 不在本机",
        system_agent: "系统 Agent 不会被替换",
        skipped: "已跳过",
      } as Record<string, string>,
      existing: "本机已有的 Project 与 Agent",
      keep: "保留本机的",
      keepHint: "只恢复本机没有的内容。",
      replace: "用备份替换",
      replaceHint:
        "Project 的模型与设置被替换，本机已填的 API key 保留；Agent 替换前自动保存一个快照。",
      nothingToDo: "这个备份里没有需要在本机恢复的内容。",
      confirm: "恢复",
      confirmReplace: "替换并恢复",
      cancel: "取消",
      close: "关闭",
      stop: "停止",
      progress: (part: string, done: number, total: number): string => `${part} ${done} / ${total}`,
    },
    result: {
      restored: (counts: string, skipped: number): string =>
        `已恢复 ${counts === "" ? "0 项" : counts}${skipped > 0 ? `；跳过 ${skipped} 项` : ""}。`,
      count: (kind: "projects" | "plugins" | "agents" | "sessions", n: number): string =>
        `${n} ${{ projects: "个 Project", plugins: "个插件", agents: "个 Agent", sessions: "条对话" }[kind]}`,
      joiner: "、",
      replaced: (projects: number, agents: number): string =>
        `替换了 ${projects} 个 Project、${agents} 个 Agent。`,
      todoKeys: (project: string, keys: string): string =>
        `${project}：在模型页为 ${keys} 填写 API key。`,
      todoWorkspace: (project: string): string =>
        `${project}：默认 Workspace 不在这台电脑上，请重新选择。`,
      todoVault: (agent: string, keys: string): string =>
        `${agent}：在 Vault 中重新填写 ${keys} 的值。`,
      todoSchedules: (agent: string, n: number): string =>
        `${agent}：${n} 个定时任务已关闭，请在定时任务页打开这台电脑应运行的任务。`,
      reloadHint: "刷新页面后，新的 Project 与 Agent 出现在列表中。",
      reload: "刷新",
      archived: "恢复的对话在「已归档对话」中。",
      openArchived: "打开",
      failed: (name: string, message: string): string => `未能恢复 ${name}：${message}`,
      stopped: "已停止。已恢复的内容保留，再次恢复会跳过它们。",
    },
  },
};

const en: typeof zh = {
  backup: {
    title: "Backup",
    scope: "Everyone on this server",
    info: "Back up the parts you choose into one file, and restore them here or on another computer.",
    partsLabel: "Parts to back up",
    rows: {
      projects: { title: "Projects", hint: "Models and settings, without API keys." },
      plugins: { title: "Plugin list", hint: "A restore downloads the plugins again." },
      "agent-state": {
        title: "Agents",
        hint: "Instructions, Skills, memory and apps, without vault values.",
      },
      traces: { title: "Conversations", hint: "A restore puts them in Archived chats." },
    },
    notIn:
      "Accounts, keys, messaging bots, usage history and the files in Workspaces are not in a backup.",
    keepSafe:
      "A backup file holds your conversations: keep it as private as they are. A restore keeps what is already here unless you choose otherwise.",
    backUpAll: "Back up everything",
    backUpSome: (n: number): string =>
      n === 0 ? "Back up selected" : `Back up ${n} ${n === 1 ? "part" : "parts"}`,
    restore: "Restore from a file…",
    backupLine: {
      packing: (size) => (size === null ? "Packing…" : `Packing… ${size}`),
      done: (name, size) => `Backed up as ${name} (${size})`,
      showInFolder: "Show in folder",
      failed: (reason) => `Backup failed: ${reason}`,
      retry: "Retry",
    },
    parts: {
      projects: "Projects",
      plugins: "Plugins",
      "agent-state": "Agents",
      traces: "Conversations",
    },
    dialog: {
      title: "Restore from a file",
      checking: "Checking the file…",
      problem: {
        not_a_backup: "This file is not a PenguinHarness backup.",
        damaged: "This backup is damaged or incomplete and cannot be restored.",
        format_too_new: "This backup was made by a newer version. Update PenguinHarness first.",
        part_missing: "This backup does not contain this part.",
      },
      readFailed: (reason: string): string => `Could not read this backup: ${reason}`,
      madeBy: (date: string, version: string, os: string): string =>
        `Made on ${date} by PenguinHarness ${version} on ${os}.`,
      newer: (version: string): string =>
        `It was made by a newer version (${version}); each item is checked as it is restored.`,
      planLine: (part: string, add: number, here: number, skipped: number): string =>
        [
          `${part}: ${add} to restore`,
          here > 0 ? `${here} already here` : "",
          skipped > 0 ? `${skipped} skipped` : "",
        ]
          .filter((s) => s !== "")
          .join(", "),
      leftAlone: (part: string): string => `${part}: not restored`,
      leftOut: (n: number): string =>
        n === 1
          ? "1 item could not be included when this backup was made (past an Agent package's caps, or unreadable)."
          : `${n} items could not be included when this backup was made (past an Agent package's caps, or unreadable).`,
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
      existing: "Projects and Agents already here",
      keep: "Keep what is here",
      keepHint: "Only what this server does not have is restored.",
      replace: "Replace with the backup",
      replaceHint:
        "A Project's models and settings are replaced; API keys entered here are kept. An Agent's current State is saved as a snapshot first.",
      nothingToDo: "Nothing in this backup needs restoring here.",
      confirm: "Restore",
      confirmReplace: "Replace and restore",
      cancel: "Cancel",
      close: "Close",
      stop: "Stop",
      progress: (part: string, done: number, total: number): string => `${part} ${done} / ${total}`,
    },
    result: {
      restored: (counts: string, skipped: number): string =>
        `Restored ${counts === "" ? "nothing" : counts}${skipped > 0 ? `; ${skipped} skipped` : ""}.`,
      count: (kind: "projects" | "plugins" | "agents" | "sessions", n: number): string => {
        const [one, many] = {
          projects: ["Project", "Projects"],
          plugins: ["plugin", "plugins"],
          agents: ["Agent", "Agents"],
          sessions: ["conversation", "conversations"],
        }[kind];
        return `${n} ${n === 1 ? one : many}`;
      },
      joiner: ", ",
      replaced: (projects: number, agents: number): string =>
        `Replaced ${projects} ${projects === 1 ? "Project" : "Projects"} and ${agents} ${agents === 1 ? "Agent" : "Agents"}.`,
      todoKeys: (project: string, keys: string): string =>
        `${project}: enter API keys for ${keys} on the Models page.`,
      todoWorkspace: (project: string): string =>
        `${project}: the default Workspace is not on this computer; choose it again.`,
      todoVault: (agent: string, keys: string): string =>
        `${agent}: enter the vault values of ${keys}.`,
      todoSchedules: (agent: string, n: number): string =>
        `${agent}: ${n === 1 ? "1 scheduled task is" : `${n} scheduled tasks are`} switched off; turn on the ones this computer should run.`,
      reloadHint: "Reload the page to see the restored Projects and Agents in the lists.",
      reload: "Reload",
      archived: "Restored conversations are in Archived chats.",
      openArchived: "Open",
      failed: (name: string, message: string): string => `${name} was not restored: ${message}`,
      stopped: "Stopped. What was restored stays; restoring again skips it.",
    },
  },
};

export const S = defineStrings({ zh, en });

/** A name in both languages at once, for the Settings search. */
export const bilingual = (pick: (d: typeof zh) => string) => ({ en: pick(en), zh: pick(zh) });
