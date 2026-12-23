/**
 * The messages of the input command, its CLI contribution's own group: the host's table
 * spreads this file in. Field names and shapes are unchanged.
 */

export interface InputText {
  /** `penguin session input`: send a message into an existing session (steer when running, task when idle). */
  input: {
    desc: string;
    message: string;
    /** Poll form on a session that has produced no assistant text yet. */
    noReplyYet(): string;
    /** The poll's Session is idle, and its last run failed. */
    lastRunFailed(why: string): string;
    /** The poll's Session is idle, and its last run was stopped. */
    lastRunStopped(why: string): string;
    /** A call needs an approval and the input is no terminal: the message's own run is stopped. */
    approvalNoTerminal(tool: string, session: string): string;
    /** The same in a run the message only steered: it waits, the call undecided; `command` shows it and takes the answer. */
    approvalLeft(tool: string, command: string): string;
  };
}

/** The English half of this contribution's messages. */
export const inputEn: InputText = {
  input: {
    desc: "Send a message into a session (steering while it runs, a new task when idle); without -m, print its most recent assistant reply. The session defaults to the agent's most recent one",
    message: "Message text (omit to poll the session's last assistant reply instead)",
    noReplyYet: () => "(no assistant reply yet)",
    lastRunFailed: (why) => `The last run failed: ${why}`,
    lastRunStopped: (why) => `The last run was stopped: ${why}`,
    approvalNoTerminal: (tool, session) =>
      `The run was stopped: ${tool} needs approval, and there is no terminal to ask on. Run it in a terminal. From a script, penguin run --session ${session} --approve <mode> names a mode, and the Session then keeps it.`,
    approvalLeft: (tool, command) =>
      `${tool} needs approval, and there is no terminal to ask on. The run was already under way, so it was not stopped: it waits. To see what it asks and answer it: ${command}`,
  },
};

/** The Chinese half of this contribution's messages. */
export const inputZh: InputText = {
  input: {
    desc: "向会话发送消息（运行中即插话，空闲时发起新 Task）；不带 -m 时输出其最近一条助手回复。省略 session id 即取当前 Agent 最近一次会话",
    message: "消息文本（省略时改为轮询该会话的最近助手回复）",
    noReplyYet: () => "（还没有助手回复）",
    lastRunFailed: (why) => `上一次运行失败：${why}`,
    lastRunStopped: (why) => `上一次运行被停止：${why}`,
    approvalNoTerminal: (tool, session) =>
      `运行已停止：${tool} 需要审批，而这里没有终端可以询问。请在终端里运行。在脚本里可以用 penguin run --session ${session} --approve <mode> 指定模式，但这个会话此后会一直使用该模式。`,
    approvalLeft: (tool, command) =>
      `${tool} 需要审批，而这里没有终端可以询问。这次运行在发送之前就已开始，因此没有停止它，它会一直等待。查看它问了什么并回答：${command}`,
  },
};
