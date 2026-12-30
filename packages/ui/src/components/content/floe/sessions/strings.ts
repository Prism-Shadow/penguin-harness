/** The board's words, by the language of the reply it stands in. */
import type { BoardAction, BoardColumn, SessionState } from "./board-model";

export interface BoardStrings {
  title: string;
  empty: string;
  loading: string;
  /** The last reading failed; what is shown is older. */
  stale: string;
  retry: string;
  untitled: string;
  column: Readonly<Record<BoardColumn, string>>;
  state: Readonly<Record<SessionState, string>>;
  archived: string;
  action: Readonly<Record<BoardAction, string>>;
  more: (hidden: number) => string;
  fewer: string;
  jump: string;
  count: (column: string, count: number) => string;
  /** What the composer is given for the user to finish or send. */
  answer: (title: string) => string;
  resume: (title: string) => string;
}

export const BOARD_STRINGS: Readonly<Record<"zh" | "en", BoardStrings>> = {
  en: {
    title: "Session board",
    empty: "No sessions yet.",
    loading: "Loading…",
    stale: "Not up to date: the last update failed.",
    retry: "Try again",
    untitled: "Untitled session",
    column: { yours: "Needs you", working: "In progress", check: "To check", done: "Done" },
    state: {
      new: "Not started",
      working: "Working",
      approval: "Waits for approval",
      question: "Asks you",
      done: "Finished",
      checked: "Checked",
      failed: "Failed",
      cut_off: "Cut off by a restart",
      stopped: "Stopped",
      unreported: "Ended, result not reported",
      gone: "Deleted",
    },
    archived: "Archived",
    action: {
      answer: "Answer",
      decide: "Decide",
      resume: "Continue",
      stop: "Stop",
      check: "Mark checked",
    },
    more: (hidden) => `${hidden} more`,
    fewer: "Show fewer",
    jump: "Go to the board",
    count: (column, count) => `${column} ${count}`,
    answer: (title) => `About “${title}”: `,
    resume: (title) => `Continue “${title}”.`,
  },
  zh: {
    title: "会话看板",
    empty: "还没有会话。",
    loading: "正在读取…",
    stale: "不是最新状态：上次更新没有成功。",
    retry: "重试",
    untitled: "未命名会话",
    column: { yours: "待你处理", working: "进行中", check: "待检查", done: "完成" },
    state: {
      new: "未开始",
      working: "正在做",
      approval: "等待审批",
      question: "有问题问你",
      done: "做完了",
      checked: "已检查",
      failed: "失败",
      cut_off: "被重启中断",
      stopped: "已停止",
      unreported: "已结束，没有说明结果",
      gone: "已删除",
    },
    archived: "已归档",
    action: {
      answer: "回答",
      decide: "去审批",
      resume: "继续",
      stop: "停止",
      check: "标为已检查",
    },
    more: (hidden) => `还有 ${hidden} 个`,
    fewer: "收起",
    jump: "回到看板",
    count: (column, count) => `${column} ${count}`,
    answer: (title) => `关于「${title}」：`,
    resume: (title) => `继续做「${title}」。`,
  },
};
