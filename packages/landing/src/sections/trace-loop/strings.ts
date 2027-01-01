/** The words of the RSI Loop's figure and its steps, in both languages. */
const zh = {
  figure:
    "示意图（演示数据）：先是探索模式。长对话压缩后，一个后台 Agent 回看，把多次出现的要求记为习惯。然后五个评估 Agent 同时各读一份 Trace 并打分，三份失分；优化 Agent 读这三份 Trace，找到同一个原因。最后只改一条规则，重跑全部案例，分数严格提高，从 v1 升级到 v2，否则回退。",
  steps: {
    explore: { name: "探索模式", note: "回看长对话，记下习惯" },
    review: { name: "多 Agent 审阅 Trace", note: "各读一份并打分，再找出共同的失分原因" },
    upgrade: { name: "升级", note: "重跑全部案例，分数严格提高才升级，否则回退" },
  },
  looker: "后台 Agent 回看",
  habit: "记住习惯：先给结论，再解释",
  evaluator: (n: number) => `评估 Agent ${n}`,
  evaluatorShort: (n: number) => `评估 ${n}`,
  full: "满分",
  lost: "失分",
  fullShort: "满分",
  lostShort: "失分",
  optimizer: "优化 Agent",
  cause: "开场前一天内退票，没有收手续费",
  change: "开场前一天内退票，收取手续费",
  rerun: "重跑全部案例",
};

const en: typeof zh = {
  figure:
    "A diagram with staged data. First, Exploration Mode: after a long conversation is compacted, a background agent looks back over it and keeps what was asked for again and again as a habit. Then five evaluator agents read one Trace each at the same time and score it. Three lose points, and the optimizer reads those three and finds one cause. Last, one rule changes, every case runs again, and a strictly higher score takes v1 to v2. Otherwise it rolls back.",
  steps: {
    explore: { name: "Exploration Mode", note: "Looks back and keeps your habits" },
    review: {
      name: "Many agents review Traces",
      note: "Each scores one, then one cause is found",
    },
    upgrade: { name: "Upgrade", note: "Every case again: strictly higher, or roll back" },
  },
  looker: "A background agent looks back",
  habit: "Habit kept: conclusion first",
  evaluator: (n) => `Evaluator ${n}`,
  evaluatorShort: (n) => `Eval ${n}`,
  full: "Full marks",
  lost: "Points lost",
  fullShort: "Full",
  lostShort: "Lost",
  optimizer: "Optimizer",
  cause: "Within a day of the show, no fee was charged",
  change: "Within a day of the show, charge the fee",
  rerun: "Every case runs again",
};

export const traceLoopStrings = (locale: "zh" | "en") => (locale === "zh" ? zh : en);
