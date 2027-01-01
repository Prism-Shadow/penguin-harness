import { DUG } from "./records";

/** Whether the picture shows more than the conversation and the web: this machine as well. */
const here = DUG.length > 2;

/** The words of the RSI Loop's figure and its steps, in both languages. */
const zh = {
  figure:
    "示意图（演示数据）：一个 Agent 站在环上，自己走完整个循环。它先在后台自己挖掘历史与环境信息，补足所知；接着五个评估 Agent 同时各读一份 Trace 并打分，三份失分，优化 Agent 找到同一个原因；然后它给自己改一条规则，重跑全部案例，分数严格提高，从 v1 升级到 v2，否则回退。同一个 Agent 再以 v2 进入下一轮。",
  steps: {
    dig: {
      name: "自己挖掘",
      note: `探索模式：后台 Agent 自己挖掘${here ? "对话历史、本机项目、Claude Code 与 Codex 历史和互联网" : "对话历史与互联网"}`,
    },
    review: {
      name: "多 Agent 审阅 Trace",
      note: "评估 Agent 各读一份并打分，优化 Agent 找出共同原因",
    },
    evolve: { name: "自己进化", note: "改自己一处，重跑全部案例，分数严格提高才升级，否则回退" },
  },
  again: "同一个 Agent，以 v2 进入下一轮",
  found: here ? "已记住：习惯、约定与最新信息" : "已记住：习惯与最新信息",
  lostCount: (n: number) => `${n} 份 Trace 失分`,
  evaluator: (n: number) => `评估 Agent ${n}`,
  evaluatorShort: (n: number) => `评估 ${n}`,
  full: "满分",
  lost: "失分",
  fullShort: "满分",
  lostShort: "失分",
  cause: "开场前一天内退票，没有收手续费",
  change: "开场前一天内退票，收取手续费",
  rerun: "重跑全部案例",
};

const en: typeof zh = {
  figure:
    "A diagram with staged data. One Agent stands on a ring and goes round the whole loop by itself. In the background it digs in its history and surroundings for what it did not know. Five evaluator agents read one Trace each at the same time and score it; three lose points, and the optimizer finds one cause. Then the Agent changes one rule of its own and every case runs again: a strictly higher score takes it from v1 to v2, otherwise it rolls back. The same Agent goes round again as v2.",
  steps: {
    dig: {
      name: "Explores",
      note: here
        ? "Exploration Mode: background agents dig in the conversation, this machine and the web"
        : "Exploration Mode: a background agent digs in the long conversation and on the web",
    },
    review: {
      name: "Many agents review Traces",
      note: "Each evaluator scores one Trace, and the optimizer finds the common cause",
    },
    evolve: {
      name: "Evolves",
      note: "It changes one thing and reruns every case: a strictly higher score, or it rolls back",
    },
  },
  again: "The same Agent goes round again, as v2",
  found: here
    ? "Remembered: habits, conventions, latest facts"
    : "Remembered: habits and the latest facts",
  lostCount: (n) => `${n} Traces lost points`,
  evaluator: (n) => `Evaluator ${n}`,
  evaluatorShort: (n) => `Eval ${n}`,
  full: "Full marks",
  lost: "Points lost",
  fullShort: "Full",
  lostShort: "Lost",
  cause: "Within a day of the show, no fee was charged",
  change: "Within a day of the show, charge the fee",
  rerun: "Every case runs again",
};

export const traceLoopStrings = (locale: "zh" | "en") => (locale === "zh" ? zh : en);
