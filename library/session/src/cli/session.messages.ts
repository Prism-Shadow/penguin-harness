/**
 * The messages of the session command, its CLI contribution's own group: the host's table
 * spreads this file in. Field names and shapes are unchanged.
 */

export interface SessionText {
  /** `penguin session`: the group that lists, reads, messages, renames, compacts sessions and lists their subagents. */
  session: {
    /** Group description. */
    desc: string;
    /** `penguin session rename`'s own description. */
    renameDesc: string;
    /** rename's optional session_id argument. */
    renameSessionId: string;
    /** rename's required -t/--title option. */
    renameTitle: string;
    /** The success line (short id form; the full id is what --json prints). */
    renamed(sessionId: string, title: string): string;
    /** `penguin session compact` description. */
    compactDesc: string;
    /** compact's optional session_id argument. */
    compactSessionId: string;
    /** compact's optional --focus flag. */
    compactFocus: string;
    /** compact's optional --dry-run flag. */
    compactDryRun: string;
    /** Output line when compaction starts immediately. */
    compactStarted(sessionId: string): string;
    /** Output line when compaction is queued for the active Task's next turn checkpoint. */
    compactQueued(sessionId: string): string;
  };
  /** `penguin session subagents`: a Session's direct subagent children and whether each runs. */
  subagents: {
    desc: string;
    /** The optional session_id argument. */
    sessionId: string;
    /** --running: keep only the running children. */
    running: string;
    /** No child at all (or, with --running, none running). */
    empty(sessionId: string): string;
    emptyRunning(sessionId: string): string;
    colSubagentId(): string;
    colAgent(): string;
    colTitle(): string;
    colState(): string;
    /** When the child's latest round started, and when it ended (blank while it runs). */
    colStarted(): string;
    colEnded(): string;
    stateRunning(): string;
    stateIdle(): string;
  };
}

/** The English half of this contribution's messages. */
export const sessionEn: SessionText = {
  session: {
    desc: "Work with the project's sessions: list them, read a session's history, send it a message, rename or compact it, list its subagents",
    renameDesc:
      "Set a session's title (the manual rename; the auto-generated title never overwrites it)",
    renameSessionId:
      "The session to rename (full id or a unique fragment, e.g. the 8-hex tail; default: PENGUIN_SESSION_ID, else the agent's most recent session)",
    renameTitle: "The new title",
    renamed: (sessionId, title) => `Renamed ${sessionId} to \u201c${title}\u201d`,
    compactDesc: "Compact a session's context (or preview what would happen with --dry-run)",
    compactSessionId:
      "The session to compact (full id or unique fragment; default: PENGUIN_SESSION_ID, else the agent's most recent session)",
    compactFocus:
      "Optional focus instruction for summarization (<= 4,000 characters; not allowed in discard mode)",
    compactDryRun:
      "Preview triggers, pruning estimates, retained turns, restored files, and hooks without LLM calls or disk writes",
    compactStarted: (sessionId) => `Started compaction for session ${sessionId}.`,
    compactQueued: (sessionId) =>
      `Queued compaction for session ${sessionId} (will run at the active Task's next turn checkpoint).`,
  },
  subagents: {
    desc: "List a session's subagents and whether each is running (default: the calling session)",
    sessionId:
      "The parent session (full id or a unique fragment; default: PENGUIN_SESSION_ID, else the agent's most recent session)",
    running: "Only the subagents that are running",
    empty: (sessionId) => `Session ${sessionId} has no subagents.`,
    emptyRunning: (sessionId) => `No subagent of session ${sessionId} is running.`,
    colSubagentId: () => "SUBAGENT_ID",
    colAgent: () => "AGENT",
    colTitle: () => "TITLE",
    colState: () => "STATE",
    colStarted: () => "STARTED",
    colEnded: () => "ENDED",
    stateRunning: () => "running",
    stateIdle: () => "idle",
  },
};

/** The Chinese half of this contribution's messages. */
export const sessionZh: SessionText = {
  session: {
    desc: "管理 Project 的会话：列出会话、查看历史、发送消息、重命名、压缩上下文、查看子会话",
    renameDesc: "设置会话标题（手动重命名；自动生成的标题不会覆盖它）",
    renameSessionId:
      "要重命名的会话，完整 id 或唯一片段（如末尾 8 位十六进制；缺省 PENGUIN_SESSION_ID，再缺省取当前 Agent 最近一次会话）",
    renameTitle: "新标题",
    renamed: (sessionId, title) => `已将 ${sessionId} 重命名为「${title}」`,
    compactDesc: "压缩会话上下文（或使用 --dry-run 预演将发生的操作）",
    compactSessionId:
      "要压缩的会话，完整 id 或唯一片段（缺省 PENGUIN_SESSION_ID，再缺省取当前 Agent 最近一次会话）",
    compactFocus: "可选的摘要侧重说明（不超过 4,000 字符；discard 模式下不支持）",
    compactDryRun:
      "仅预演触发条件、工具输出裁剪估算、保留轮次、恢复状态与钩子判定，不调用模型也不写盘",
    compactStarted: (sessionId) => `已开始压缩会话 ${sessionId}。`,
    compactQueued: (sessionId) =>
      `已为会话 ${sessionId} 排队压缩（将在当前运行任务的下一个回合检查点触发）。`,
  },
  subagents: {
    desc: "列出会话的子会话及其是否在运行（缺省为调用方会话）",
    sessionId:
      "父会话，完整 id 或唯一片段（缺省 PENGUIN_SESSION_ID，再缺省取当前 Agent 最近一次会话）",
    running: "只列运行中的子会话",
    empty: (sessionId) => `会话 ${sessionId} 没有子会话。`,
    emptyRunning: (sessionId) => `会话 ${sessionId} 没有运行中的子会话。`,
    colSubagentId: () => "SUBAGENT_ID",
    colAgent: () => "AGENT",
    colTitle: () => "标题",
    colState: () => "状态",
    colStarted: () => "开始",
    colEnded: () => "结束",
    stateRunning: () => "运行中",
    stateIdle: () => "空闲",
  },
};
