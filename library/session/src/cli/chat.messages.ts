/**
 * The messages of the chat command, its CLI contribution's own group: the host's table
 * spreads this file in. Field names and shapes are unchanged.
 */

import { DEFAULT_CHAT_THINKING_LEVELS } from "@prismshadow/penguin-core";

const LEVEL_CHOICES = DEFAULT_CHAT_THINKING_LEVELS.join("|");

export interface ChatText {
  chat: {
    desc: string;
    resume: string;
    /** chat's --verbose: start with full tool output (collapsing off). */
    verbose: string;
  };

  /** `penguin chat --tui`, the full-screen client. */
  tui: {
    option: string;
    /** `--tui` without a terminal to draw on. */
    needsTerminal: string;
    /** The first line of a conversation: the keys. */
    hints: string;
    /** The title of an open approval. */
    question(tool: string, ofSubagent: boolean): string;
    /** Under it: how to answer, or that the message being written comes first, or how to see all of the call. */
    answer: string;
    /** The same while a part of the call is out of sight: Enter alone answers nothing then. */
    answerCut: string;
    finishFirst: string;
    scroll: string;
    /** Instead of the question, where the window has no room for it. */
    enlarge: string;
    /** A message that failed while the next one was being written. */
    unsent(text: string): string;
    /** After a selection with the mouse: the terminal decides whether it takes the copy. */
    copied: string;
    /** The status line's states. */
    ready: string;
    sending: string;
    running: string;
    waiting: string;
    away: string;
    /** In their place after a first Ctrl+C with nothing to stop. */
    leave: string;
    /** The button back to the end of the conversation. */
    newest: string;
    thinking: string;
    /** A command that has to wait for the end of the run; it stays in the message box. */
    afterRun(command: string): string;
    /** What each command does, for the list that `/` opens. */
    commands: Record<string, string>;
  };

  /** `/thinking` display when the Session pins no level: the Agent's configured default applies. */
  chatThinkingConfigured(): string;

  chatHints(): string;
  composerModeState(command: string, enabled: boolean): string;

  confirmExit(): string;
  steerPrompt(): string;
  /** Dim line when an approval opens while a line is being written: that line's Enter comes first. */
  approvalAfterLine(): string;

  /** Acknowledgment printed when a line typed mid-run is queued as steering (echoes the text; delivered between turns). */
  steerQueued(text: string): string;

  /** Acknowledgment when a message sent while the Session compacts is queued to start after it (echoes the text). */
  messageQueued(text: string): string;

  /** Prompt shown when `/compact` has nothing to compact (session just started / two consecutive compactions). */
  compactNothing(): string;

  /** Feedback after `/clear`: the next message starts a fresh blank Session; the old Session stays on disk (its resume command is printed right above when it has a Trace record). */
  clearDone(): string;

  /** The chat's line under its banner while it has no Session yet: one is created at the first message. */
  chatNewConversation(): string;

  /** A command that needs a conversation (`/compact`, `/clear`) typed before the first message. */
  chatNoConversation(): string;

  /** Creating the Session for the first message failed: the message was not sent, and the next Enter sends it again. */
  chatMessageKept(): string;

  /** The banner's model when the chat names none and the Project's default model cannot be read. */
  chatProjectDefaultModel(): string;

  /** The banner's model when the chat names none and the Project has no default model. */
  chatNoDefaultModel(): string;

  /** The line under the banner when the Project has no default model: the commands that list the models and set one. */
  chatNoticeNoDefaultModel(listCommand: string, defaultCommand: string): string;

  /** The line under the banner when the chat's model is not one of the Project's: the command that adds it. */
  chatNoticeModelNotConfigured(model: string, listCommand: string, addCommand: string): string;

  /** The line under the banner when no API key reaches the chat's model: the command that sets one, and the variable the server would read it from, if any. */
  chatNoticeNoKey(model: string, keyCommand: string, envKey: string | undefined): string;

  /** Appended to a notice when the chat talks to another machine's server: `penguin config` edits the machine it runs on. */
  chatNoticeRemote(server: string): string;

  /** `/goal` usage error (missing objective / malformed command). */
  goalUsage(): string;

  /**
   * `/thinking` with no argument: the level this Session is pinned to (by `--thinking` or
   * `/thinking`), else the Agent's configured level, and the levels to change it to — the
   * model's own where the server reports them, else every level.
   */
  thinkingCurrent(level: string, choices?: readonly string[]): string;

  /** A level the conversation's model does not list: the level a request at it applies as there (the request itself is unchanged). */
  thinkingApplied(level: string, applied: string): string;

  /** `/thinking <level>` accepted: the Session is pinned to it, effective from the next request; the reply advises compacting first — a mid-context change invalidates the provider's cached context (never written to the Agent config). */
  thinkingSet(level: string): string;

  /** `/thinking <level>` before the first message: the Session created then is pinned to it. */
  thinkingHeld(level: string): string;

  /** Bare `/switch-model`: the Session's current model (a formatted label) plus the usage; a switch compacts first. */
  switchModelCurrent(model: string): string;

  /** `/switch-model` with anything but exactly `<provider> <model_id>`. */
  switchModelUsage(): string;

  /** After `/switch-model` completed: the model the Session was on and the one it is on now (formatted labels). */
  switchModelDone(previous: string, next: string): string;

  /** `/switch-model <provider> <model_id>` before the first message: the Session created then runs on it. */
  switchModelHeld(model: string): string;

  /** `/verbose` toggled on: tool output renders in full from here on. */
  verboseOn(): string;

  /** `/verbose` toggled off: long tool output is collapsed again from here on. */
  verboseOff(): string;

  /** --resume is mutually exclusive with --workspace/--model-id/--provider (the resumed Session keeps its own); points at `/switch-model` for changing the model inside the chat. */
  resumeNoOverride(): string;

  /** --resume given without a session id, and the current Agent has no Session at all. */
  resumeNoSession(): string;

  /** One-line prompt shown after a successful resume, before rendering history. */
  resumedBanner(sessionId: string, messageCount: number): string;
  /** Dim line after a resumed Session's history when it is still running: the chat follows the run before its first prompt, and says what typing, Ctrl-C and /exit do meanwhile. */
  chatFollowingResumed(): string;
  /** Dim line where a run joined under way had more records than the server still holds: how many are not shown. */
  chatRunOmitted(count: number): string;
  /** Dim line when the server cannot hand over a run under way (an older server or machine): upgrade it. */
  chatServerTooOld(): string;

  /** Example resume command shown when the REPL exits (dim print; only when this session has a resumable record). */
  resumeHint(command: string): string;
}

/** The English half of this contribution's messages. */
export const chatEn: ChatText = {
  chat: {
    desc: "Open the interactive REPL",
    resume:
      "Resume an existing Session (defaults to the agent's most recent one); workspace and model follow the original Session (/switch-model changes the model inside the chat, compacting first)",
    verbose:
      "Show full tool output (by default long tool outputs are collapsed to their first and last lines; /verbose toggles it mid-chat)",
  },

  tui: {
    option:
      "Open the chat full screen: the message box stays in place while the agent works (needs a terminal)",
    needsTerminal:
      "penguin chat --tui needs a terminal for input and output. Run penguin chat without --tui here.",
    hints:
      "Enter sends, Shift+Enter or \\ then Enter starts a new line. / lists the commands. Ctrl+O unfolds tool output.",
    question: (tool, ofSubagent) => `Allow ${tool}?${ofSubagent ? " (a subagent asks)" : ""}`,
    answer: "Enter or y Enter: allow · n Enter: deny · any other text is a message",
    answerCut: "y Enter: allow · n Enter: deny · any other text is a message",
    finishFirst: "Finish your message with Enter first, then answer",
    scroll: "PgUp/PgDn: more",
    enlarge: "A tool asks for approval. Enlarge the window to read it. Ctrl+C denies.",
    unsent: (text) =>
      `Your message was not sent. Press ↑ in the empty message box to get it back:\n${text}`,
    copied: "Copied, if the terminal allows it",
    ready: "ready",
    sending: "sending",
    running: "running · Ctrl+C stops",
    waiting: "needs your answer",
    away: "waiting for the server",
    leave: "Ctrl+C again to leave",
    newest: "newest",
    thinking: "thinking",
    afterRun: (command) => `${command} works once the agent has finished. Ctrl+C stops it.`,
    commands: {
      goal: "Work until an objective is reached",
      compact: "Shorten the context",
      clear: "Start a new conversation",
      thinking: "Show or change the thinking level",
      "switch-model": "Show or change the model",
      verbose: "Fold or unfold tool output",
      exit: "Leave; a running task goes on",
    },
  },

  chatThinkingConfigured: () => "agent default",

  chatHints: () =>
    "Type a message to start a conversation. End a line with \\ to continue it; type while a task runs to steer the agent; Ctrl-C interrupts.\nCommands: /goal (run to completion), /compact, /clear (new session), /thinking, /switch-model <provider> <model_id> (compacts first), /verbose (full tool output), /exit.",

  steerPrompt: () => "> Steer ",
  approvalAfterLine: () =>
    "This tool call needs your approval. Finish your message with Enter first.",
  confirmExit: () => "Exit penguin? [y/N] ",

  steerQueued: (text) => `» steering queued (delivered with the next turn): ${text}`,

  messageQueued: (text) => `» queued (sent when the current run ends): ${text}`,

  compactNothing: () => "[compaction] nothing to compact yet",

  clearDone: () =>
    "[clear] your next message starts a fresh session (the previous one is kept and resumable)",

  chatNewConversation: () => "New conversation: it is created when you send your first message.",

  chatNoConversation: () =>
    "[chat] no conversation yet: it is created when you send your first message",

  chatMessageKept: () => "Your message was not sent: press Enter to send it again.",

  chatProjectDefaultModel: () => "the Project's default model",

  chatNoDefaultModel: () => "none (the Project has no default model)",

  chatNoticeNoDefaultModel: (listCommand, defaultCommand) =>
    `No default model yet. List the models with \`${listCommand}\` and set one with \`${defaultCommand}\`, or pick one for this chat with /switch-model <provider> <model_id>.`,

  chatNoticeModelNotConfigured: (model, listCommand, addCommand) =>
    `${model} is not one of this Project's models. Add it with \`${addCommand}\` (\`${listCommand}\` lists them).`,

  chatNoticeNoKey: (model, keyCommand, envKey) =>
    `${model} has no API key yet. Set one with \`${keyCommand}\`${envKey ? `, or set ${envKey} in the server's environment` : ""}.`,

  chatNoticeRemote: (server) => `Run it on the machine that runs ${server}.`,

  goalUsage: () => "Usage: /goal[:<budget>] <objective>  (e.g. /goal:500k fix all failing tests)",

  thinkingCurrent: (level, choices) =>
    `[thinking] level: ${level} (this Session's) — change with /thinking <${choices?.join("|") ?? LEVEL_CHOICES}>`,

  thinkingApplied: (level, applied) =>
    `[thinking] this model does not tell ${level} apart: it applies as ${applied}`,

  thinkingSet: (level) =>
    `[thinking] level pinned to ${level} for this Session, effective from the next request — changing it invalidates the model's cached context, so /compact first is recommended (the Agent config is unchanged)`,

  thinkingHeld: (level) =>
    `[thinking] the new conversation will be pinned to ${level} (the Agent config is unchanged)`,

  switchModelCurrent: (model) =>
    `[model switch] current model: ${model} — switch with /switch-model <provider> <model_id> (the context is compacted on the current model first)`,

  switchModelUsage: () =>
    "Usage: /switch-model <provider> <model_id>  (e.g. /switch-model deepseek deepseek-v4-pro; penguin config model list shows the configured models)",

  switchModelDone: (previous, next) => `[model switch] model: ${previous} → ${next}`,

  switchModelHeld: (model) => `[model switch] the new conversation will use ${model}`,

  composerModeState: (command, enabled) => `/${command} ${enabled ? "on" : "off"}`,
  verboseOn: () => "[verbose] on — tool output from here on shows in full",

  verboseOff: () =>
    "[verbose] off — long tool output from here on is collapsed (/verbose to toggle)",

  resumeNoOverride: () =>
    "--resume does not accept --workspace, --model-id or --provider: the resumed Session keeps its own. To change its model, run /switch-model <provider> <model_id> inside the chat (it compacts the context first).",

  resumeNoSession: () => "No session to resume: this agent has no recorded sessions yet.",

  resumedBanner: (sessionId, messageCount) =>
    `[resumed] ${sessionId} · ${messageCount} message${messageCount === 1 ? "" : "s"} in the current context`,
  chatFollowingResumed: () =>
    "[running] This Session is still running; following it here. Type to steer it, press Ctrl-C to stop it, or /exit to leave it running.",
  chatRunOmitted: (count) =>
    `… ${count} earlier record${count === 1 ? "" : "s"} of this run not shown (penguin session log shows them all)`,
  chatServerTooOld: () =>
    "This server cannot hand over a run under way; upgrade it. Until then the chat shows the history and what streams from here on.",

  resumeHint: (command) => `To continue this conversation: ${command}`,
};

/** The Chinese half of this contribution's messages. */
export const chatZh: ChatText = {
  chat: {
    desc: "打开交互式 REPL",
    resume:
      "恢复既有 Session 继续对话（缺省恢复当前 Agent 最近一次）；Workspace 与模型沿用原 Session（会话内可用 /switch-model 切换模型，会先压缩上下文）",
    verbose: "显示完整工具输出（缺省折叠过长的工具输出、只保留首尾数行；/verbose 可随时切换）",
  },

  tui: {
    option: "全屏打开聊天：Agent 工作时输入框保持在原位（需要终端）",
    needsTerminal:
      "penguin chat --tui 的输入和输出都需要终端。请在这里运行不带 --tui 的 penguin chat。",
    hints:
      "Enter 发送，Shift+Enter 或先输入 \\ 再按 Enter 换行。输入 / 列出命令。Ctrl+O 展开工具输出。",
    question: (tool, ofSubagent) => `允许 ${tool}？${ofSubagent ? "（子 Agent 请求）" : ""}`,
    answer: "Enter 或 y Enter：允许 · n Enter：拒绝 · 其他内容会作为消息发送",
    answerCut: "y Enter：允许 · n Enter：拒绝 · 其他内容会作为消息发送",
    finishFirst: "请先按 Enter 发出正在输入的消息，再回答",
    scroll: "PgUp/PgDn：查看其余",
    enlarge: "有工具在请求批准。请放大窗口后查看。按 Ctrl+C 拒绝。",
    unsent: (text) => `消息没有发出。清空输入框后按 ↑ 可以取回：\n${text}`,
    copied: "已复制（终端允许时）",
    ready: "就绪",
    sending: "正在发送",
    running: "运行中 · Ctrl+C 停止",
    waiting: "等待你的回答",
    away: "正在等待服务器",
    leave: "再按一次 Ctrl+C 离开",
    newest: "最新",
    thinking: "思考",
    afterRun: (command) => `Agent 结束后才能使用 ${command}。按 Ctrl+C 可以停止它。`,
    commands: {
      goal: "持续工作，直到达成目标",
      compact: "压缩上下文",
      clear: "开始新对话",
      thinking: "查看或更改思考强度",
      "switch-model": "查看或切换模型",
      verbose: "折叠或展开工具输出",
      exit: "离开，运行中的任务会继续",
    },
  },

  chatThinkingConfigured: () => "Agent 配置值",

  chatHints: () =>
    "输入消息发起对话。行尾 \\ 续行；运行中输入可插话引导；Ctrl-C 中断。\n命令：/goal（以目标模式运行至完成）、/compact、/clear（新会话）、/thinking、/switch-model <provider> <model_id>（先压缩上下文）、/verbose（完整工具输出）、/exit。",

  steerPrompt: () => "> 插话 ",
  approvalAfterLine: () => "此工具调用需要你批准。请先按回车结束正在输入的消息。",
  confirmExit: () => "确认退出 penguin？[y/N] ",

  steerQueued: (text) => `» 插话已排队（随下一轮送达）：${text}`,

  messageQueued: (text) => `» 已排队（当前运行结束后发出）：${text}`,

  compactNothing: () => "[压缩] 当前上下文为空，无需压缩",

  clearDone: () => "[清空] 下一条消息将开启全新 Session（原会话仍保留，可恢复）",

  chatNewConversation: () => "新对话：发出第一条消息时才会创建。",

  chatNoConversation: () => "[对话] 还没有对话：发出第一条消息时才会创建",

  chatMessageKept: () => "消息没有发出：按回车键重新发送。",

  chatProjectDefaultModel: () => "Project 的默认模型",

  chatNoDefaultModel: () => "未设置（Project 没有默认模型）",

  chatNoticeNoDefaultModel: (listCommand, defaultCommand) =>
    `还没有默认模型。用 \`${listCommand}\` 查看模型，再用 \`${defaultCommand}\` 设置默认模型；也可以用 /switch-model <分组> <模型 id> 为这次对话选一个。`,

  chatNoticeModelNotConfigured: (model, listCommand, addCommand) =>
    `${model} 不在这个 Project 的模型里。用 \`${addCommand}\` 添加（\`${listCommand}\` 可查看已有模型）。`,

  chatNoticeNoKey: (model, keyCommand, envKey) =>
    `${model} 还没有 API Key。用 \`${keyCommand}\` 设置${envKey ? `，或在服务器的环境变量里设置 ${envKey}` : ""}。`,

  chatNoticeRemote: (server) => `请在运行 ${server} 的那台机器上执行。`,

  goalUsage: () => "用法：/goal[:<预算>] <目标>（例如 /goal:500k 修复所有失败的测试）",

  thinkingCurrent: (level, choices) =>
    `[思考] 当前等级：${level}（本 Session）——用 /thinking <${choices?.join("|") ?? LEVEL_CHOICES}> 修改`,

  thinkingApplied: (level, applied) => `[思考] 该模型不区分 ${level}，实际按 ${applied} 生效`,

  thinkingSet: (level) =>
    `[思考] 本 Session 的等级已钉为 ${level}，下一轮请求起生效——更换思考等级会使模型缓存失效，建议先 /compact 压缩上下文（不改动 Agent 配置）`,

  thinkingHeld: (level) => `[思考] 新对话的等级将钉为 ${level}（不改动 Agent 配置）`,

  switchModelCurrent: (model) =>
    `[切换模型] 当前模型：${model}——用 /switch-model <provider> <model_id> 切换（会先用当前模型压缩上下文）`,

  switchModelUsage: () =>
    "用法：/switch-model <provider> <model_id>（例如 /switch-model deepseek deepseek-v4-pro；penguin config model list 列出已配置的模型）",

  switchModelDone: (previous, next) => `[切换模型] 模型：${previous} → ${next}`,

  switchModelHeld: (model) => `[切换模型] 新对话将使用 ${model}`,

  composerModeState: (command, enabled) => `/${command} ${enabled ? "已开启" : "已关闭"}`,
  verboseOn: () => "[详细输出] 已开启——后续工具输出完整显示（/verbose 切换）",

  verboseOff: () => "[详细输出] 已关闭——后续过长的工具输出将折叠（/verbose 切换）",

  resumeNoOverride: () =>
    "--resume 不接受 --workspace、--model-id 与 --provider：均沿用原 Session。如需换模型，请在会话内使用 /switch-model <provider> <model_id>（会先压缩上下文）。",

  resumeNoSession: () => "没有可恢复的 Session：当前 Agent 还没有任何会话记录。",

  resumedBanner: (sessionId, messageCount) =>
    `[已恢复] ${sessionId} · 当前上下文共 ${messageCount} 条消息`,
  chatFollowingResumed: () =>
    "[运行中] 该 Session 仍在运行，已在此接上：输入即插话，Ctrl-C 中断，/exit 离开（Task 继续运行）。",
  chatRunOmitted: (count) =>
    `… 此次运行更早的 ${count} 条记录未显示（penguin session log 可查看全部）`,
  chatServerTooOld: () =>
    "该服务端不支持接续正在进行的运行，请升级服务端；在此之前只显示历史与此后的实时输出。",

  resumeHint: (command) => `继续本次对话：${command}`,
};
