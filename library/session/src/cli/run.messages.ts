/**
 * The messages of the run command, its CLI contribution's own group: the host's table
 * spreads this file in. Field names and shapes are unchanged.
 */

export interface RunText {
  run: {
    desc: string;
    message: string;
    /** run's --goal: goal mode, with an optional token budget value (`--goal 500k`). */
    goal: string;
    /** run's --session: reuse an existing Session (full id or unique fragment). */
    session: string;
    /** run's --background: POST the task and exit immediately, printing the session id. */
    background: string;
    /** --session combined with --workspace / the model pair: both fixed at creation. */
    sessionNoOverride(): string;
    /** The retired --source given a value other than `benchmark`. Removed at 0.3.0 with the flag. */
    sourceInvalid(value: string): string;
    /** The retired `--source benchmark`, accepted as a no-op until 0.3.0: why it is ignored. */
    sourceIgnored(): string;
    /** --background never waits, so a wait budget cannot apply to it. */
    timeoutWithBackground(): string;
    /** A call needs an approval, --approve was not given and the input is no terminal: the run is stopped. */
    approvalNoTerminal(tool: string, mode: string): string;
    /** The same when a command-policy rule sent the call to a person, which no approval mode changes. */
    approvalRule(tool: string, rule: string): string;
    /** --background (or --timeout 0) without --approve, and the new Session's mode asks: nothing is started. */
    approvalUnseen(mode: string): string;
    /** The Session made for a run that was then refused could not be deleted. */
    emptySessionLeft(sessionId: string): string;
    /** A run left on the server asks before tool calls; `command` shows what it asks and takes the answer. */
    approvalMayWait(mode: string, command: string): string;
    /** The command leaves a run that waits for an approval now; `command` as above. */
    approvalWaits(command: string): string;
    /** Stands behind such a command when the token is only in this command's environment. */
    answerNeedsToken(): string;
    /** run's --title: name the Session being run (manual rename; the auto-title never overwrites it; with --session it renames the reused Session). */
    title: string;
  };

  /** run's --goal given an empty/whitespace -m (the objective must be non-empty text). */
  goalObjectiveEmpty(): string;
}

/** The English half of this contribution's messages. */
export const runEn: RunText = {
  run: {
    desc: "Run a single Task",
    message: "Prompt for this Task",
    goal: "Goal mode: loop until the goal completes; optional token budget (e.g. 500k, 2m)",
    session: "Reuse an existing Session (full id or a unique fragment, e.g. the 8-hex tail)",
    background: "Post the task and exit immediately, printing the session id",
    title:
      "Name the Session (manual rename; the auto-generated title never overwrites it; with --session, renames the reused Session)",
    sessionNoOverride: () =>
      "--session reuses an existing Session: --workspace, --model-id and --provider cannot be combined with it (the Session keeps its own; /switch-model inside penguin chat --resume changes its model, compacting first).",
    sourceInvalid: (value) =>
      `Invalid --source value "${value}". penguin run takes no --source: every Session it creates is a CLI Session.`,
    sourceIgnored: () =>
      "--source benchmark is no longer needed and is ignored: every Session penguin run creates is a CLI Session, archived until you unarchive it (Web App: Settings › Conversations & storage › Archived chats).",
    timeoutWithBackground: () =>
      "--timeout bounds the wait, and --background does not wait: drop one of them.",
    approvalNoTerminal: (tool, mode) =>
      `The run was stopped: ${tool} needs approval (approval mode ${mode}), and there is no terminal to ask on. Run it in a terminal, or name a mode with --approve.`,
    approvalRule: (tool, rule) =>
      `The run was stopped: the command-policy rule ${rule} wants a person to approve ${tool} in every approval mode, and there is no terminal to ask on. Run it in a terminal, or change the rule under Security policy in the Project settings.`,
    approvalUnseen: (mode) =>
      `Nothing was started: the run would ask before tool calls (approval mode ${mode}), and nobody would see the question. Name a mode with --approve, or run it in a terminal without --background.`,
    emptySessionLeft: (sessionId) =>
      `[note] the empty Session ${sessionId} could not be deleted: delete it in the Web App (Settings › Conversations & storage › Archived chats)`,
    approvalMayWait: (mode, command) =>
      `[approval mode ${mode}] this Session asks before tool calls, and waits for each answer. To see what it asks and answer it: ${command}`,
    approvalWaits: (command) =>
      `The run waits for an approval and goes no further without it. To see what it asks and answer it: ${command}`,
    answerNeedsToken: () => "(PENGUIN_API_TOKEN must be set there as it is here)",
  },

  goalObjectiveEmpty: () => "Goal mode requires a non-empty objective: pass it via -m.",
};

/** The Chinese half of this contribution's messages. */
export const runZh: RunText = {
  run: {
    desc: "单次运行一个 Task",
    message: "本次 Task 的 Prompt",
    goal: "目标模式：循环运行直至目标完成；可选 token 预算（如 500k、2m）",
    session: "复用既有 Session（完整 id 或唯一片段，如末尾 8 位十六进制）",
    background: "提交任务后立即退出，打印 session id",
    title:
      "为 Session 命名（手动重命名；自动生成的标题不会覆盖它；配合 --session 时重命名被复用的 Session）",
    sessionNoOverride: () =>
      "--session 复用既有 Session：不能与 --workspace、--model-id、--provider 同时使用（均沿用该 Session；如需换模型，在 penguin chat --resume 内用 /switch-model，会先压缩上下文）。",
    sourceInvalid: (value) =>
      `无效的 --source 取值 "${value}"。penguin run 不再接受 --source：它创建的每个会话都是 CLI 会话。`,
    sourceIgnored: () =>
      "--source benchmark 已不再需要，已忽略：penguin run 创建的每个会话都是 CLI 会话，默认归档，列在 Web App 设置的「已归档对话」中，取消归档后进入侧栏。",
    timeoutWithBackground: () => "--timeout 限定等待，而 --background 不等待：二者去其一。",
    approvalNoTerminal: (tool, mode) =>
      `运行已停止：${tool} 需要审批（审批模式 ${mode}），而这里没有终端可以询问。请在终端里运行，或用 --approve 指定模式。`,
    approvalRule: (tool, rule) =>
      `运行已停止：命令策略规则 ${rule} 要求在任何审批模式下都由人批准 ${tool}，而这里没有终端可以询问。请在终端里运行，或在 Project 设置的安全策略页修改这条规则。`,
    approvalUnseen: (mode) =>
      `没有启动：这次运行会在工具调用前询问（审批模式 ${mode}），而没有人会看到。请用 --approve 指定模式，或不带 --background 在终端里运行。`,
    emptySessionLeft: (sessionId) =>
      `[提示] 未能删除空会话 ${sessionId}：请在 Web App（设置 › 对话与存储 › 已归档对话）中删除`,
    approvalMayWait: (mode, command) =>
      `[审批模式 ${mode}] 这个会话会在工具调用前询问，每次都等到有人回答。查看它问了什么并回答：${command}`,
    approvalWaits: (command) =>
      `运行正在等待审批，得到答复之前不会继续。查看它问了什么并回答：${command}`,
    answerNeedsToken: () => "（那里也要像这里一样设置 PENGUIN_API_TOKEN）",
  },

  goalObjectiveEmpty: () => "目标模式需要非空的目标文本：请通过 -m 传入。",
};
