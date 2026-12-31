/** The words beside the first screen's film, in both languages; the film's own are its scene's. */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const zh = {
  /** The film in words, for a screen reader. */
  picture:
    "PenguinHarness 窗口：用户要求做一个退票客服机器人，Agent 生成应用并在对话旁打开。v1 漏收了开场前一天的退票手续费，评测未通过；Agent 修正规则并复测，通过后升级到 v2，顾客按规则提交退票。",
  demo: "演示",
  live: "打开可交互的应用",
};

export type HeroStageCopy = typeof zh;

const en: HeroStageCopy = {
  picture:
    "The PenguinHarness window. The prompt asks for a refund support bot; the agent builds the app and opens it beside the chat. v1 misses the fee for refunds the day before a show and fails its evaluation. The agent fixes the rule, evaluates it again, and upgrades to v2. The customer requests the refund under the right rule.",
  demo: "Demo",
  live: "Open the interactive app",
};

/** The copy in the page's language. */
export function useHeroStageCopy(): HeroStageCopy {
  return useSiteLocale().locale === "zh" ? zh : en;
}
