/**
 * Backup & move's UI copy: its own zh and en tables, outside the app dictionaries. Read as `S`
 * inside this folder: the face's live view (`defineStrings` in @prismshadow/penguin-web-plugin)
 * answers from the table of the language on screen, so components keep reading `S.backup.*` at
 * render time and a language switch still reaches them. A new string is added here, to both
 * tables, and nowhere else — `en` is typed by `zh`, so a key missing from it is a type error.
 */
import { defineStrings } from "@prismshadow/penguin-web-plugin";
import type { BackupFormatProblem } from "../format/format";
import type { BackupPart, BackupScope } from "../types";

const zh = {
  /** Settings › Server › Backup & move (this folder). */
  backup: {
    /** The page's name on the rail and over the pane, and its "?" beside the heading. */
    title: "备份与迁移",
    /** The heading over the card of parts. */
    partsTitle: "按部分备份",
    info: "按部分备份这台服务器：Project 的模型与设置、插件列表、Agent 与对话记录，可以分别备份，也可以一次备份全部；在本机或另一台电脑上逐项恢复，本机已有的内容默认保留。任何备份都不含账号与登录、API key 与 Vault 的值、消息机器人、Workspace 文件夹和用量记录。备份文件里有对话内容，请像对待对话本身一样妥善保管。",
    rows: {
      all: { title: "全部", hint: "以下四部分，放在一个文件中。" },
      projects: { title: "Project", hint: "每个 Project 的模型与设置。不含 API key。" },
      plugins: {
        title: "插件列表",
        hint: "装了哪些插件、各由哪个 Project 使用。恢复时重新下载插件。",
      },
      "agent-state": {
        title: "Agent",
        hint: "每个 Agent 的指令、Skill、记忆与应用。不含 Vault 的值；定时任务恢复后处于关闭状态。",
      },
      traces: { title: "对话记录", hint: "全部对话的记录。恢复的对话放在「已归档对话」中。" },
    } satisfies Record<BackupScope, { title: string; hint: string }>,
    backUp: "备份",
    restore: "恢复…",
    /** The row's own line for its last «Back up»: the same download the download panel lists. */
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
      title: (what: string): string => `恢复：${what}`,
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
    title: "Backup & move",
    partsTitle: "By part",
    info: "Back up this server by part: each Project's models and settings, the plugin list, the Agents and the conversations, one by one or all in one file; restore them here or on another computer, part by part, keeping what is already here unless you choose otherwise. No backup holds accounts and sign-ins, API keys and vault values, messaging bots, Workspace folders or usage history. A backup file holds your conversations: keep it as private as they are.",
    rows: {
      all: { title: "Everything", hint: "The four parts below in one file." },
      projects: {
        title: "Projects",
        hint: "Each Project's models and settings. API keys are not included.",
      },
      plugins: {
        title: "Plugin list",
        hint: "Which plugins are installed and which Project uses each. The plugins are downloaded again on restore.",
      },
      "agent-state": {
        title: "Agents",
        hint: "Each Agent's instructions, Skills, memory and apps. Vault values are not included; scheduled tasks arrive switched off.",
      },
      traces: {
        title: "Conversations",
        hint: "The record of every conversation. Restored conversations go to Archived chats.",
      },
    },
    backUp: "Back up",
    restore: "Restore…",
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
      title: (what: string): string => `Restore: ${what}`,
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
