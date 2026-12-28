/**
 * The messages of the sessionruntime command, its CLI contribution's own group: the host's
 * table spreads this file in. Field names and shapes are unchanged.
 */

import { DEFAULT_CHAT_THINKING_LEVELS } from "@prismshadow/penguin-core";
import { type BareEnter, answerKeys, BARE_ENTER } from "./approval-answer.js";

const EN_LEVELS = `${DEFAULT_CHAT_THINKING_LEVELS.slice(0, -1).join(", ")}, or ${DEFAULT_CHAT_THINKING_LEVELS.at(-1)}`;
const ZH_LEVELS = DEFAULT_CHAT_THINKING_LEVELS.join("、");

function headerEn(
  kind: "chat" | "run",
  version: string,
  agentId: string,
  workspace: string,
  model: string,
  server: string,
): string {
  return [
    `PenguinHarness ${kind} ${version}`,
    `Agent: ${agentId}`,
    `Workspace: ${workspace}`,
    `Model: ${model}`,
    `Server: ${server}`,
  ].join("\n");
}

function headerZh(
  kind: "chat" | "run",
  version: string,
  agentId: string,
  workspace: string,
  model: string,
  server: string,
): string {
  return [
    `PenguinHarness ${kind} ${version}`,
    `Agent：${agentId}`,
    `Workspace：${workspace}`,
    `模型：${model}`,
    `服务器：${server}`,
  ].join("\n");
}

export interface SessionRuntimeText {
  // —— Runtime output ——
  /**
   * Startup banner: product + subcommand + the CLI's build identity (`penguin --version`'s
   * string, which names a source build's commit) on the first line, then Agent / Workspace /
   * Model / Server each on its own line — the server as client.ts connectionLabel spells it.
   */
  header(
    kind: "chat" | "run",
    version: string,
    agentId: string,
    workspace: string,
    model: string,
    server: string,
  ): string;

  taskInterrupted(): string;

  /** Ctrl-C while a one-shot run waits for owed background reports: the wait ended, the work runs on. */
  waitEnded(): string;

  /** Invalid token-budget value (chat `/goal:<budget>` or run `--goal <budget>`). */
  goalBudgetInvalid(value: string): string;

  /** Invalid `--thinking` / `/thinking` value (lists the selectable levels). */
  thinkingInvalid(value: string): string;

  /** 409 `task_in_progress` / `compacting`: the Session is busy (possibly driven from another surface). */
  switchModelBusy(): string;

  /** 409 `same_model`: the Session already runs on the target. */
  switchModelSame(model: string): string;

  /** 409 `model_not_configured`: the target is not in the Project config; names the `penguin config model` commands to list and add models. */
  switchModelNotConfigured(model: string, listCommand: string, addCommand: string): string;

  /** 409 `model_unavailable`: the target is configured but cannot be constructed (e.g. no credential); `detail` is the server's message, verbatim (may be empty). */
  switchModelUnavailable(model: string, detail: string): string;

  /** A switch that could not summarize handed the history over by its Trace path: the file the new model reads it from (absent for a Session that records no Trace). */
  switchModelHandedOver(tracePath?: string): string;

  /** Dim line announcing one goal round (printed before the round runs). */
  goalRound(round: number): string;

  /** Dim summary line after a goal ends: how it ended, rounds run, tokens consumed. */
  goalFinished(
    outcome: "complete" | "blocked" | "budget_limited" | "aborted",
    rounds: number,
    tokens: string,
  ): string;

  /**
   * Approval prompt text (the tool call is already streamed above and directly precedes this prompt,
   * so no index and no re-rendering). `bareEnter` is what Enter alone does at this question, shown
   * in its keys; the ordinary question's by default.
   */
  approvePrompt(bareEnter?: BareEnter): string;
  /** A line that was neither yes nor no: the question follows again. */
  approveUnclear(): string;
  /** A yes that came before anybody can have read the question: it follows again. */
  approveTooSoon(): string;
  /** The open question was answered on another surface; the decision follows where it is known. */
  approveElsewhere(): string;
  /** The open question went with the run that asked it. */
  approveStopped(): string;
  /** The run is over, and a subagent it left in the background waits on: this terminal no longer asks. */
  approveStays(): string;
  /** The answer found no open question. */
  approveLate(): string;
  /** The server did not take the answer. */
  approveNotTaken(reason: string): string;
  /** No reply came, or a gateway's error: the answer may have reached the server. */
  approveUnconfirmed(reason: string): string;
  /** Under a path of the call that waits: it leads outside the Session's workspace, and where to. */
  approveOutside(path: string): string;
  /** The same for a path that has come to lead there since the person allowed the call. */
  approveMoved(path: string): string;
  /** The same for a path the disk gave no answer about in time; `again`: the person allowed the call before. */
  approveUnchecked(path: string, again: boolean): string;
  /** Near the question: arguments the call names more than once, `names` separated by commas. */
  approveRepeated(names: string): string;
  /** The model's own description of the call that waits: its word, not what runs. */
  approveSaid(text: string): string;
  /** Under the call: how many of its characters are printed as marks because nobody would see them. */
  approveHidden(count: number): string;
  /** In place of the arguments when the call carries none, or a value is an empty text. */
  approveNoArguments(): string;
  approveEmpty(): string;
  /** The name of the arguments when they are no JSON object and print as they were sent. */
  approveRaw(): string;
  /** Before the question, when the call is longer than the window. */
  approveLong(lines: number): string;

  /** Prompt for an invalid --approve mode. */
  approveModeInvalid(value: string): string;

  /** run/chat given only one of --model-id / --provider: a model reference is always an explicit pair, never a lookup. */
  modelRefIncomplete(): string;
}

/** The English half of this contribution's messages. */
export const sessionruntimeEn: SessionRuntimeText = {
  header: headerEn,

  taskInterrupted: () => "[current conversation interrupted]",

  waitEnded: () =>
    "[stopped waiting]: background work keeps running, and its result will arrive in this session as a new message",

  goalBudgetInvalid: (value) =>
    `Invalid token budget "${value}". Use a positive number with an optional k/m suffix (500k, 2m).`,

  thinkingInvalid: (value) => `Invalid thinking level "${value}". Use ${EN_LEVELS}.`,

  switchModelBusy: () =>
    "[model switch] the Session is busy (a task or a compaction is running); switch once it finishes",

  switchModelSame: (model) => `[model switch] already on ${model}; nothing to switch`,

  switchModelNotConfigured: (model, listCommand, addCommand) =>
    `[model switch] ${model} is not in the Project config: ${listCommand} lists the configured models, ${addCommand} adds it`,

  switchModelUnavailable: (model, detail) =>
    `[model switch] ${model} is configured but cannot be used${detail ? `: ${detail}` : ""}`,

  switchModelHandedOver: (tracePath) =>
    `[model switch] no summary: the new model reads the earlier history from its Trace file${tracePath ? ` ${tracePath}` : ""}`,

  goalRound: (round) => `[goal] round ${round}`,

  goalFinished: (outcome, rounds, tokens) => {
    const label = {
      complete: "completed",
      blocked: "blocked (see the final reply for what it needs)",
      budget_limited: "stopped: token budget exhausted",
      aborted: "interrupted",
    }[outcome];
    return `[goal] ${label} · ${rounds} round${rounds === 1 ? "" : "s"} · tokens ${tokens}`;
  },

  approvePrompt: (bareEnter = BARE_ENTER) => `? Approve this tool call? ${answerKeys(bareEnter)} `,
  approveUnclear: () =>
    "That is neither yes nor no, so nothing has run. Type y to approve or n to deny.",
  approveTooSoon: () =>
    "That came before you could read the question, so nothing has run. Type y to approve or n to deny.",
  approveElsewhere: () => "Answered elsewhere.",
  approveStopped: () => "The run that asked was stopped. There is nothing left to answer.",
  approveStays: () =>
    "A subagent in the background still waits for approval. Answer it in the Web App.",
  approveLate: () => "This answer came too late and decided nothing: the question was closed.",
  approveNotTaken: (reason) =>
    `This answer decided nothing, and the question stays open: ${reason}`,
  approveUnconfirmed: (reason) =>
    `The server did not confirm this answer, so it may not have counted: ${reason}`,
  approveOutside: (path) => `Outside the workspace: ${path}`,
  approveMoved: (path) => `Asked again: this path now leads outside the workspace, to ${path}`,
  approveUnchecked: (path, again) =>
    `${again ? "Asked again: could" : "Could"} not be checked in time, may lead outside the workspace: ${path}`,
  approveRepeated: (names) => `Unusual: given more than once, only the last counts: ${names}`,
  approveSaid: (text) => `The agent says: ${text}`,
  approveHidden: (count) =>
    count === 1
      ? "1 character here would not be seen. It is shown as a mark."
      : `${count} characters here would not be seen. They are shown as marks.`,
  approveNoArguments: () => "Called without arguments",
  approveEmpty: () => "(empty)",
  approveRaw: () => "arguments, as sent",
  approveLong: (lines) =>
    `This call takes ${lines} lines, more than the window shows. Scroll up to its first line before you answer.`,

  approveModeInvalid: (value) =>
    `Invalid approval mode "${value}". Use allow-all, deny-all, read-only, or always-ask.`,

  modelRefIncomplete: () =>
    "--model-id and --provider must be given together: a model reference is always an explicit (provider, model_id) pair. Omit both to use the Project default model.",
};

/** The Chinese half of this contribution's messages. */
export const sessionruntimeZh: SessionRuntimeText = {
  header: headerZh,

  taskInterrupted: () => "[已中断当前对话]",

  waitEnded: () => "[已停止等待]：后台工作仍在运行，结果会作为新消息回到此会话",

  goalBudgetInvalid: (value) =>
    `无效的 token 预算 "${value}"：应为正数，可带 k/m 后缀（500k、2m）。`,

  thinkingInvalid: (value) => `无效的思考等级 "${value}"。请使用 ${ZH_LEVELS}。`,

  switchModelBusy: () => "[切换模型] 会话正忙（任务或压缩进行中），请待其结束后再切换",

  switchModelSame: (model) => `[切换模型] 已在使用 ${model}，无需切换`,

  switchModelNotConfigured: (model, listCommand, addCommand) =>
    `[切换模型] Project 配置中没有 ${model}：${listCommand} 列出已配置的模型，${addCommand} 可添加它`,

  switchModelUnavailable: (model, detail) =>
    `[切换模型] ${model} 已配置但无法使用${detail ? `：${detail}` : ""}`,

  switchModelHandedOver: (tracePath) =>
    `[切换模型] 未生成摘要：新模型按需读取此前的 Trace 文件${tracePath ? ` ${tracePath}` : ""}`,

  goalRound: (round) => `[目标] 第 ${round} 轮`,

  goalFinished: (outcome, rounds, tokens) => {
    const label = {
      complete: "已完成",
      blocked: "受阻（所缺条件见最后一条回复）",
      budget_limited: "已停止：token 预算耗尽",
      aborted: "已中断",
    }[outcome];
    return `[目标] ${label} · 共 ${rounds} 轮 · tokens ${tokens}`;
  },

  approvePrompt: (bareEnter = BARE_ENTER) => `? 批准此工具调用？${answerKeys(bareEnter)} `,
  approveUnclear: () =>
    "这既不是“是”也不是“否”，因此尚未执行。输入 y 或“是”批准，输入 n 或“否”拒绝。",
  approveTooSoon: () =>
    "问题刚刚出现，你还来不及看清，因此尚未执行。输入 y 或“是”批准，输入 n 或“否”拒绝。",
  approveElsewhere: () => "已在别处回答。",
  approveStopped: () => "提出此问题的运行已停止，无需再回答。",
  approveStays: () => "后台的子 Agent 仍在等待审批，请在 Web App 中回答。",
  approveLate: () => "这个回答来得太晚，没有生效：该问题已经关闭。",
  approveNotTaken: (reason) => `这个回答没有生效，问题仍在等待回答：${reason}`,
  approveUnconfirmed: (reason) => `服务器没有确认这个回答，它可能没有生效：${reason}`,
  approveOutside: (path) => `在工作区之外：${path}`,
  approveMoved: (path) => `再次询问：这个路径现在指向工作区之外：${path}`,
  approveUnchecked: (path, again) =>
    `${again ? "再次询问：" : ""}未能及时检查，可能指向工作区之外：${path}`,
  approveRepeated: (names) => `异常：重复给出，只有最后一个生效：${names}`,
  approveSaid: (text) => `Agent 的说明：${text}`,
  approveHidden: (count) => `这里有 ${count} 个看不见的字符，已用标记显示。`,
  approveNoArguments: () => "调用时没有参数",
  approveEmpty: () => "（空）",
  approveRaw: () => "参数原文",
  approveLong: (lines) => `这次调用共 ${lines} 行，超出窗口。请先向上滚动到第一行再回答。`,

  approveModeInvalid: (value) =>
    `无效的审批模式 "${value}"。请使用 allow-all、deny-all、read-only 或 always-ask。`,

  modelRefIncomplete: () =>
    "--model-id 与 --provider 必须成对给出：模型引用始终是显式的 (provider, model_id) 组合。两者都不给则使用 Project 默认模型。",
};
