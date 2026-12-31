/** Words of the two scenes in open space, in both languages; those in the pictures are the app's. */
const zh = {
  window:
    "PenguinHarness 的窗口：左边的对话里，Agent 按要求生成退票客服应用；应用在右侧运行；评测表显示 v1 有一项未通过，v2 全部通过。",
  ring: "同一次运行在 RSI Loop 上走一圈：v1 错误答复全额退款；评测有一项未通过；Agent 修正手续费规则；复测全部通过；应用升级为 v2，按规则收取手续费。",
  demo: "演示",
};

const en: typeof zh = {
  window:
    "The PenguinHarness window. In the conversation on the left the agent builds a refund support app, the app runs on the right, and the evaluation shows one case that v1 failed and v2 passes.",
  ring: "One run goes round the RSI Loop: v1 wrongly offers a full refund, the evaluation fails on one case, the agent corrects the fee rule, the retest passes on every case, and the app becomes v2, which applies the fee.",
  demo: "Demo",
};

export const openSpaceStrings = (locale: "zh" | "en") => (locale === "zh" ? zh : en);
