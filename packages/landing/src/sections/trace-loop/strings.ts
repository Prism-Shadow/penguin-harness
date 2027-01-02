import type { Name } from "./plan";

/** The words of the RSI Loop's figure, in both languages. */
interface Words {
  figure: string;
  /** `short` is the line on a phone. */
  steps: Record<Name, { name: string; note: string; short: string }>;
}

const zh: Words = {
  figure: `示意图（演示数据）：一个 Agent 沿一条闭合的路绕行三个平台，每绕一圈升级一个版本。信息挖掘：它从对话、本机项目、Claude Code 与 Codex 历史和互联网中收集信息。Trace 审阅：多个评估 Agent 同时各读一份 Trace 并打分，优化 Agent 把失分之处归为一个原因。进化：它据此改自己一处，重跑全部案例，只有分数更高，闸门才打开，从 v1 升级到 v2；否则闸门不开，它沿虚线退回，版本不变。`,
  steps: {
    explore: {
      name: "信息挖掘",
      note: "对话、本机与互联网",
      short: "对话、本机与互联网",
    },
    review: {
      name: "Trace 审阅",
      note: "多个 Agent 同时审阅，找出共同原因",
      short: "同时审阅，找出共因",
    },
    evolve: { name: "进化", note: "分数更高才升级，否则回退", short: "分数更高才升级" },
  },
};

const en: Words = {
  figure: `A diagram with staged data. One Agent travels a closed road through three platforms and comes back one version higher. Explore: it gathers what it needs from its conversations, the projects on this computer, Claude Code, Codex and the web. Review Traces: several evaluators read one Trace each at the same time and score it, and the optimizer traces the lost points to one cause. Evolve: the Agent changes one thing in itself and reruns every case; the gate opens only for a higher score, from v1 to v2. Otherwise the gate stays shut, and the Agent goes back along the dashed way with the version it had.`,
  steps: {
    explore: {
      name: "Explore",
      note: "Chats, this computer, and the web",
      short: "Chats, computer, web",
    },
    review: {
      name: "Review Traces",
      note: "Many agents, one shared cause",
      short: "Agents find one cause",
    },
    evolve: {
      name: "Evolve",
      note: "Only a higher score moves up",
      short: "Only if it scores higher",
    },
  },
};

export const traceLoopStrings = (locale: "zh" | "en") => (locale === "zh" ? zh : en);
