import type { Lang } from "../site/prefs"

/** The 33 builds behind the home page's comparison, and how they were counted, as the page says it. */
export const method: Record<Lang, string[]> = {
  en: [
    "December 27 to 29, 2026: nine requests, one model (DeepSeek Flash), 15 builds with Penguin Kit and its guide, 18 with our earlier guide and components.",
    "Each build had at most 15 million tokens and 90 minutes (60 for 12 of the earlier builds, which stopped one). “Finished” means the Agent ended by itself before that, with an app that opens. Unfinished builds count in the averages. The limit is checked before each request to the model, so a build can end a little above it.",
    "Tokens are the usage the model’s service reported: input, input read again from the cache (about 96% of all) and output. Lines and characters are page code and CSS, without icons.",
  ],
  zh: [
    "2026 年 12 月 27 日至 29 日，九个需求，同一个模型（DeepSeek Flash）。用 Penguin Kit 和它的指南做了 15 次，用我们上一代的指南和组件做了 18 次。",
    "每次最多 1500 万 token，90 分钟（上一代有 12 次是 60 分钟，其中一次因此停下）。“做完”指 Agent 在上限之前自己收工，应用能打开。没做完的也算进平均数。上限在每次请求模型之前检查，所以有几次略微超过。",
    "token 按模型服务返回的用量计，包括输入、从缓存重读的输入（约占 96%）和输出。行数和字符数只算页面代码和 CSS，图标不算。",
  ],
}

/** One app that was built. The other side is always our earlier guide and components: an Agent with neither was not measured. */
export interface Build {
  request: keyof typeof requests
  /** What ended it: the Agent itself, or one of the two limits. */
  end: "finished" | "tokens" | "time"
  /** In millions, all of them. */
  tokens: number
  /** Lines of CSS. */
  css: number
}

/** In millions, for each build. */
export const LIMIT = 15

export const requests = {
  recipes: { en: "Recipes", zh: "菜谱" },
  signup: { en: "Sign-up", zh: "报名" },
  sales: { en: "Sales", zh: "销售" },
  answers: { en: "Answers", zh: "问答" },
  expenses: { en: "Expenses", zh: "记账" },
  receipts: { en: "Receipts", zh: "收据" },
  plants: { en: "Plants", zh: "植物" },
  lending: { en: "Lending", zh: "借还" },
  words: { en: "Words", zh: "单词" },
}

export const builds: Record<"kit" | "earlier", Build[]> = {
  kit: [
    { request: "recipes", end: "finished", tokens: 13.69, css: 0 },
    { request: "recipes", end: "tokens", tokens: 15.13, css: 0 },
    { request: "signup", end: "finished", tokens: 10.95, css: 0 },
    { request: "signup", end: "finished", tokens: 11.86, css: 0 },
    { request: "sales", end: "finished", tokens: 13.18, css: 0 },
    { request: "sales", end: "finished", tokens: 8.17, css: 0 },
    { request: "answers", end: "finished", tokens: 9.95, css: 0 },
    { request: "answers", end: "finished", tokens: 15.12, css: 0 },
    { request: "expenses", end: "finished", tokens: 14.05, css: 0 },
    { request: "expenses", end: "finished", tokens: 13.18, css: 0 },
    { request: "receipts", end: "finished", tokens: 9.57, css: 0 },
    { request: "receipts", end: "finished", tokens: 14.55, css: 0 },
    { request: "plants", end: "finished", tokens: 12.95, css: 0 },
    { request: "lending", end: "finished", tokens: 9.79, css: 0 },
    { request: "words", end: "finished", tokens: 10.78, css: 0 },
  ],
  earlier: [
    { request: "recipes", end: "time", tokens: 14.60, css: 2134 },
    { request: "recipes", end: "tokens", tokens: 15.22, css: 888 },
    { request: "signup", end: "tokens", tokens: 15.01, css: 1842 },
    { request: "signup", end: "tokens", tokens: 15.08, css: 1467 },
    { request: "sales", end: "tokens", tokens: 15.21, css: 934 },
    { request: "sales", end: "finished", tokens: 9.04, css: 904 },
    { request: "answers", end: "tokens", tokens: 15.12, css: 1588 },
    { request: "answers", end: "tokens", tokens: 15.00, css: 1420 },
    { request: "expenses", end: "tokens", tokens: 15.07, css: 1142 },
    { request: "expenses", end: "tokens", tokens: 15.05, css: 1730 },
    { request: "receipts", end: "finished", tokens: 11.63, css: 791 },
    { request: "receipts", end: "tokens", tokens: 15.11, css: 732 },
    { request: "plants", end: "tokens", tokens: 15.07, css: 670 },
    { request: "plants", end: "tokens", tokens: 15.07, css: 993 },
    { request: "lending", end: "finished", tokens: 9.63, css: 571 },
    { request: "lending", end: "tokens", tokens: 15.04, css: 812 },
    { request: "words", end: "tokens", tokens: 15.07, css: 2011 },
    { request: "words", end: "tokens", tokens: 15.16, css: 1627 },
  ],
}

/** Characters of page code and CSS together, on average for one app. */
export const characters = { kit: 48_301, earlier: 76_675 }

export const mean = (side: keyof typeof builds, of: "tokens" | "css") => builds[side].reduce((sum, b) => sum + b[of], 0) / builds[side].length
export const finished = (side: keyof typeof builds) => builds[side].filter((b) => b.end === "finished").length
/** How many per cent less the first is, to the whole number. */
export const less = (now: number, before: number) => Math.round((1 - now / before) * 100)
