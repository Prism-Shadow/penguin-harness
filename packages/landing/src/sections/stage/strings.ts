/** Words of the first screen that are not in the page's own strings, in both languages. */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";

const WORDS = {
  zh: {
    /** The film in words, for a screen reader. */
    picture:
      "应用录屏：用户要求做一个退票客服机器人。Agent 生成 v1，评测发现开场前一天退票漏收手续费，修正规则后复测通过，机器人升级到 v2。",
    demo: "演示",
    live: "打开可交互的应用",
  },
  en: {
    picture:
      "A film of the app: a person asks for a refund support bot. The agent builds v1, its evaluation finds that day-before refunds leave out the fee, the rule is corrected, the retest passes and the bot is upgraded to v2.",
    demo: "Demo",
    live: "Open the interactive app",
  },
};

export const useOpeningWords = () => WORDS[useSiteLocale().locale];
