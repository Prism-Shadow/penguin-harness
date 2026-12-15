/**
 * Pi-parity TUI session actions (`/fork`, `/clone`, `/tree`, `/name`, `/copy`, `/export`)
 * wired over the real PenguinHarness server API, `InteractiveSession`, and `Transcript`.
 */
import { ApiError, listAgentSessions, shortSessionId } from "@prismshadow/penguin-server/cli";
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import { renameSession, SESSION_TITLE_MAX } from "@prismshadow/penguin-cli-runtime/server-session";
import type { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { activeWorkspace } from "./chrome.js";
import { sanitizeSingleLine } from "./screen/sanitize.js";
import type {
  NoticeTone,
  PenguinTuiScreen,
  PromptInputOptions,
  ScreenLocale,
} from "./screen/types.js";
import {
  copyTextToClipboard,
  exportTranscriptToFile,
  extractLatestAssistantResponse,
  type ClipboardRuntime,
} from "./session-actions-export.js";
import {
  buildForkPickerOptions,
  buildTreePickerOptions,
  extractForkPoints,
  fetchSessionHistory,
  forkSessionAt,
} from "./session-actions-fork.js";

export type SessionActionCommand = "fork" | "clone" | "tree" | "name" | "copy" | "export";

export type { PromptInputOptions };

export interface SessionActionOptions {
  readonly command: SessionActionCommand;
  readonly arg: string;
  readonly screen: PenguinTuiScreen;
  readonly session: InteractiveSession;
  readonly transcript: Transcript;
  readonly locale: ScreenLocale;
  readonly isCurrent: () => boolean;
  readonly notice: (text: string, tone?: NoticeTone) => void;
  readonly flash?: (text: string, tone?: NoticeTone) => void;
  readonly resume: (id: string) => Promise<void>;
}

/** Optional edge-level runtime seams for deterministic local testing without module mocking. */
export interface SessionActionRuntime {
  readonly clipboard?: ClipboardRuntime;
  readonly exportDir?: string;
  readonly now?: () => Date;
}

export type TitleValidation =
  | { readonly ok: true; readonly title: string }
  | {
      readonly ok: false;
      readonly reason: "empty" | "too_long" | "forbidden";
      readonly length: number;
    };

// Mirrors server `sessionTitle` validation (`library/session/src/session-title.ts`).
const FORBIDDEN_TITLE_CHARS = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u;

/** Normalizes and validates a manual Session title without writing to stderr or mutating exitCode. */
export function normalizeSessionTitle(raw: string): TitleValidation {
  const title = raw.replace(/\s+/g, " ").trim();
  if (title.length === 0) return { ok: false, reason: "empty", length: 0 };
  if (title.length > SESSION_TITLE_MAX) {
    return { ok: false, reason: "too_long", length: title.length };
  }
  if (FORBIDDEN_TITLE_CHARS.test(title)) {
    return { ok: false, reason: "forbidden", length: title.length };
  }
  return { ok: true, title };
}

interface ActionCopy {
  readonly noActiveSession: string;
  readonly busyCannotRun: (command: string) => string;
  readonly noForkPoints: string;
  readonly forkCreated: (shortId: string, title?: string) => string;
  readonly cloneCreated: (shortId: string, title?: string) => string;
  readonly treeEmpty: (agentId: string) => string;
  readonly alreadyViewing: (shortId: string) => string;
  readonly nameDialogTitle: string;
  readonly nameDialogSubtitle: (shortId: string) => string;
  readonly nameDialogPlaceholder: string;
  readonly nameUsage: string;
  readonly nameEmpty: string;
  readonly nameTooLong: (length: number, max: number) => string;
  readonly nameForbidden: string;
  readonly renamed: (shortId: string, title: string) => string;
  readonly copyEmpty: string;
  readonly copied: (chars: number) => string;
  readonly copyUnavailable: string;
  readonly exportEmpty: string;
  readonly exported: (displayPath: string) => string;
  readonly exportInvalidExtension: string;
  readonly exportUnsafePath: string;
  readonly exportExists: string;
  readonly actionFailed: (command: string, detail: string) => string;
}

const EN_COPY: ActionCopy = {
  noActiveSession: "No active Session yet. Send a message first.",
  busyCannotRun: (cmd) => `${cmd} cannot run while a task is in progress. Wait or press Esc.`,
  noForkPoints: "No completed assistant reply is available to fork yet.",
  forkCreated: (id, title) => (title ? `Forked to ${id} (${title}).` : `Forked to ${id}.`),
  cloneCreated: (id, title) => (title ? `Cloned to ${id} (${title}).` : `Cloned to ${id}.`),
  treeEmpty: (agentId) => `No Sessions found for Agent ${agentId}.`,
  alreadyViewing: (id) => `Already viewing Session ${id}.`,
  nameDialogTitle: "Rename Session",
  nameDialogSubtitle: (id) => `Manual title for Session ${id}`,
  nameDialogPlaceholder: "Session title",
  nameUsage: "Usage: /name <title>",
  nameEmpty: "Session title cannot be empty.",
  nameTooLong: (len, max) => `Session title is too long (${len}/${max} characters).`,
  nameForbidden: "Session title cannot contain control or bidirectional-override characters.",
  renamed: (id, title) => `Renamed Session ${id} to "${title}".`,
  copyEmpty: "No assistant response to copy yet.",
  copied: (chars) => `Copied latest assistant response (${chars} chars).`,
  copyUnavailable: "No local clipboard command found (install pbcopy, wl-copy, xclip, or xsel).",
  exportEmpty: "Nothing visible to export yet.",
  exported: (displayPath) => `Exported transcript to ${displayPath}.`,
  exportInvalidExtension: "Export path must end in .md or .html.",
  exportUnsafePath: "Export path must stay inside the current local directory.",
  exportExists: "Target file already exists; refusing to overwrite.",
  actionFailed: (cmd, detail) => `${cmd} failed: ${detail}`,
};

const ZH_COPY: ActionCopy = {
  noActiveSession: "当前还没有活跃 Session，请先发送一条消息。",
  busyCannotRun: (cmd) => `任务运行中，无法执行 ${cmd}。请等待完成或按 Esc 中断。`,
  noForkPoints: "当前会话还没有可用于分叉的已完成回复。",
  forkCreated: (id, title) => (title ? `已分叉为 ${id}（${title}）。` : `已分叉为 ${id}。`),
  cloneCreated: (id, title) => (title ? `已克隆为 ${id}（${title}）。` : `已克隆为 ${id}。`),
  treeEmpty: (agentId) => `Agent ${agentId} 还没有可切换的会话。`,
  alreadyViewing: (id) => `当前已在查看 Session ${id}。`,
  nameDialogTitle: "重命名 Session",
  nameDialogSubtitle: (id) => `为 Session ${id} 设置标题`,
  nameDialogPlaceholder: "输入会话标题",
  nameUsage: "用法：/name <标题>",
  nameEmpty: "会话标题不能为空。",
  nameTooLong: (len, max) => `会话标题过长（${len}/${max} 个字符）。`,
  nameForbidden: "会话标题不能包含控制字符或双向覆盖字符。",
  renamed: (id, title) => `已将 Session ${id} 重命名为「${title}」。`,
  copyEmpty: "当前还没有可复制的助手回复。",
  copied: (chars) => `已复制最新助手回复（${chars} 个字符）。`,
  copyUnavailable: "未找到可用的本地剪贴板工具（请安装 pbcopy、wl-copy、xclip 或 xsel）。",
  exportEmpty: "当前还没有可导出的对话内容。",
  exported: (displayPath) => `已导出对话记录至 ${displayPath}。`,
  exportInvalidExtension: "导出路径仅支持 .md 或 .html 扩展名。",
  exportUnsafePath: "导出路径必须位于当前本地目录内。",
  exportExists: "目标文件已存在，已拒绝覆盖。",
  actionFailed: (cmd, detail) => `${cmd} 失败：${detail}`,
};

function getCopy(locale: ScreenLocale): ActionCopy {
  return locale === "zh" ? ZH_COPY : EN_COPY;
}

type PromptInputFn = (options: PromptInputOptions) => Promise<string | null>;

function getPromptInput(screen: PenguinTuiScreen): PromptInputFn | null {
  const maybe = (screen as PenguinTuiScreen & { promptInput?: PromptInputFn }).promptInput;
  return typeof maybe === "function" ? maybe.bind(screen) : null;
}

function describeError(err: unknown): string {
  return sanitizeSingleLine(err instanceof Error ? err.message : String(err)) || "unknown error";
}

function isTaskBusyError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.code === "task_in_progress";
}

function isSessionBusy(opts: SessionActionOptions): boolean {
  return opts.session.busy || opts.transcript.status !== "idle";
}

async function runForkOrClone(
  opts: SessionActionOptions,
  copy: ActionCopy,
  mode: "fork" | "clone",
): Promise<void> {
  const cmd = mode === "fork" ? "/fork" : "/clone";
  const live = opts.session.session;
  if (live === null) {
    opts.notice(copy.noActiveSession, "muted");
    return;
  }
  if (isSessionBusy(opts)) {
    opts.notice(copy.busyCannotRun(cmd), "warning");
    return;
  }

  try {
    const messages = await fetchSessionHistory(opts.session.client, live.sessionId);
    if (!opts.isCurrent()) return;

    const points = extractForkPoints(messages);
    if (points.length === 0) {
      opts.notice(copy.noForkPoints, "muted");
      return;
    }

    let chosen = points.at(-1)!;
    if (mode === "fork") {
      const picked = await opts.screen.openPicker(
        buildForkPickerOptions(points, opts.arg, opts.locale),
      );
      if (!picked || !opts.isCurrent()) return;
      chosen = picked.value;
    }

    const created = await forkSessionAt(opts.session.client, live.sessionId, chosen.position);
    if (!opts.isCurrent()) return;

    const shortId = shortSessionId(created.sessionId);
    const title = created.title ? sanitizeSingleLine(created.title) : undefined;
    opts.notice(
      mode === "fork" ? copy.forkCreated(shortId, title) : copy.cloneCreated(shortId, title),
      "success",
    );
    await opts.resume(created.sessionId);
  } catch (err) {
    if (!opts.isCurrent()) return;
    if (isTaskBusyError(err)) {
      opts.notice(copy.busyCannotRun(cmd), "warning");
      return;
    }
    opts.notice(copy.actionFailed(cmd, describeError(err)), "error");
  }
}

async function runTree(opts: SessionActionOptions, copy: ActionCopy): Promise<void> {
  const agentId = opts.session.session?.agentId ?? opts.session.agentId;
  try {
    const sessions = await listAgentSessions(opts.session.client, opts.session.projectId, agentId);
    if (!opts.isCurrent()) return;

    const pickerOptions = buildTreePickerOptions(sessions, {
      currentSession: opts.session.session,
      agentId,
      currentWorkspace: activeWorkspace(opts.session),
      arg: opts.arg,
      locale: opts.locale,
    });
    if (pickerOptions.items.length === 0) {
      opts.notice(copy.treeEmpty(agentId), "muted");
      return;
    }

    const picked = await opts.screen.openPicker(pickerOptions);
    if (!picked || !opts.isCurrent()) return;

    if (
      opts.session.session !== null &&
      picked.value.sessionId === opts.session.session.sessionId
    ) {
      opts.notice(copy.alreadyViewing(shortSessionId(picked.value.sessionId)), "muted");
      return;
    }

    await opts.resume(picked.value.sessionId);
  } catch (err) {
    if (!opts.isCurrent()) return;
    opts.notice(copy.actionFailed("/tree", describeError(err)), "error");
  }
}

async function runName(opts: SessionActionOptions, copy: ActionCopy): Promise<void> {
  const live = opts.session.session;
  if (live === null) {
    opts.notice(copy.noActiveSession, "muted");
    return;
  }

  try {
    let rawTitle = opts.arg;
    if (rawTitle.trim().length === 0) {
      const promptInput = getPromptInput(opts.screen);
      if (promptInput === null) {
        opts.notice(copy.nameUsage, "muted");
        return;
      }
      const entered = await promptInput({
        title: copy.nameDialogTitle,
        subtitle: copy.nameDialogSubtitle(shortSessionId(live.sessionId)),
        initialValue: live.title ?? "",
        placeholder: copy.nameDialogPlaceholder,
        allowEmpty: false,
      });
      if (entered === null || !opts.isCurrent()) return;
      rawTitle = entered;
    }

    const validated = normalizeSessionTitle(rawTitle);
    if (!validated.ok) {
      if (validated.reason === "empty") opts.notice(copy.nameEmpty, "error");
      else if (validated.reason === "too_long") {
        opts.notice(copy.nameTooLong(validated.length, SESSION_TITLE_MAX), "error");
      } else {
        opts.notice(copy.nameForbidden, "error");
      }
      return;
    }

    const updated = await renameSession(opts.session.client, live.sessionId, validated.title);
    if (!opts.isCurrent()) return;
    const stored = updated.title ?? validated.title;
    if (opts.session.session === live && !Object.isFrozen(live)) {
      live.title = stored;
    }
    opts.notice(copy.renamed(shortSessionId(live.sessionId), stored), "success");
  } catch (err) {
    if (!opts.isCurrent()) return;
    opts.notice(copy.actionFailed("/name", describeError(err)), "error");
  }
}

function runCopy(
  opts: SessionActionOptions,
  copy: ActionCopy,
  runtime?: SessionActionRuntime,
): void {
  const text = extractLatestAssistantResponse(opts.transcript.entries);
  if (text === null) {
    opts.notice(copy.copyEmpty, "muted");
    return;
  }
  const result = copyTextToClipboard(text, runtime?.clipboard);
  if (!opts.isCurrent()) return;
  if (result.ok) {
    if (opts.flash) {
      opts.flash(copy.copied(text.length), "success");
    } else {
      opts.notice(copy.copied(text.length), "success");
    }
    return;
  }
  if (result.reason === "unavailable") {
    opts.notice(copy.copyUnavailable, "warning");
    return;
  }
  opts.notice(copy.actionFailed("/copy", result.detail ?? "clipboard error"), "error");
}

async function runExport(
  opts: SessionActionOptions,
  copy: ActionCopy,
  runtime?: SessionActionRuntime,
): Promise<void> {
  const baseDir = runtime?.exportDir ?? process.cwd();
  const exportedAt = runtime?.now?.() ?? new Date();
  const live = opts.session.session;
  const result = await exportTranscriptToFile({
    rawArg: opts.arg,
    baseDir,
    input: {
      entries: opts.transcript.entries,
      locale: opts.locale,
      ...(live ? { sessionId: live.sessionId } : {}),
      ...(live?.title ? { title: live.title } : {}),
      agentId: live?.agentId ?? opts.session.agentId,
      modelLabel: opts.session.modelLabel(),
      includeThinking: opts.screen.getThinkingVisible(),
      exportedAt,
    },
  });
  if (!opts.isCurrent()) return;

  if (result.ok) {
    opts.notice(copy.exported(result.displayPath), "success");
    return;
  }
  switch (result.reason) {
    case "empty":
      opts.notice(copy.exportEmpty, "muted");
      return;
    case "invalid_extension":
      opts.notice(copy.exportInvalidExtension, "error");
      return;
    case "unsafe_path":
      opts.notice(copy.exportUnsafePath, "error");
      return;
    case "exists":
      opts.notice(copy.exportExists, "error");
      return;
    case "io_error":
      opts.notice(copy.actionFailed("/export", result.detail ?? "write failed"), "error");
      return;
  }
}

/** Dispatches one TUI session action (`/fork`, `/clone`, `/tree`, `/name`, `/copy`, `/export`). */
export async function runSessionAction(
  opts: SessionActionOptions,
  runtime?: SessionActionRuntime,
): Promise<void> {
  if (!opts.isCurrent()) return;
  const copy = getCopy(opts.locale);

  switch (opts.command) {
    case "fork":
      await runForkOrClone(opts, copy, "fork");
      return;
    case "clone":
      await runForkOrClone(opts, copy, "clone");
      return;
    case "tree":
      await runTree(opts, copy);
      return;
    case "name":
      await runName(opts, copy);
      return;
    case "copy":
      runCopy(opts, copy, runtime);
      return;
    case "export":
      await runExport(opts, copy, runtime);
      return;
  }
}

export {
  buildForkPickerOptions,
  buildTreePickerOptions,
  extractForkPoints,
  forkSessionAt,
  orderSessionBranches,
  type ForkPoint,
} from "./session-actions-fork.js";
export {
  collectVisibleExportBlocks,
  copyTextToClipboard,
  exportTranscriptToFile,
  extractLatestAssistantResponse,
  redactSecrets,
  renderTranscriptExport,
  resolveSafeExportPath,
  type ClipboardResult,
  type ClipboardRuntime,
  type ExportFormat,
  type ExportPathValidation,
  type ExportResult,
  type TranscriptExportInput,
} from "./session-actions-export.js";
