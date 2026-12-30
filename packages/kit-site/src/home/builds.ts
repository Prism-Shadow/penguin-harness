/**
 * The 33 builds behind the home page's comparison.
 *
 * 1. December 27 to 29, 2026: nine requests, one model (DeepSeek Flash), 15 builds with Penguin Kit and
 *    its guide, 18 with our earlier guide and components.
 * 2. Each build had at most 15 million tokens and 90 minutes (60 for 12 of the earlier builds, which
 *    stopped one). "Finished" means the Agent ended by itself before that, with an app that opens.
 *    Unfinished builds count in the averages. The limit is checked before each request to the model, so a
 *    build can end a little above it.
 * 3. Tokens are the usage the model's service reported: input, input read again from the cache (about 96%
 *    of all) and output. Lines and characters are page code and CSS, without icons.
 *
 * The other side is always our earlier guide and components: an Agent with neither was not measured.
 */
export interface Build {
  request: keyof typeof requests
  /** The day in December 2026. */
  day: number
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
    { request: "recipes", day: 29, end: "finished", tokens: 13.69, css: 0 },
    { request: "recipes", day: 29, end: "tokens", tokens: 15.13, css: 0 },
    { request: "signup", day: 29, end: "finished", tokens: 10.95, css: 0 },
    { request: "signup", day: 29, end: "finished", tokens: 11.86, css: 0 },
    { request: "sales", day: 29, end: "finished", tokens: 13.18, css: 0 },
    { request: "sales", day: 29, end: "finished", tokens: 8.17, css: 0 },
    { request: "answers", day: 29, end: "finished", tokens: 9.95, css: 0 },
    { request: "answers", day: 29, end: "finished", tokens: 15.12, css: 0 },
    { request: "expenses", day: 29, end: "finished", tokens: 14.05, css: 0 },
    { request: "expenses", day: 29, end: "finished", tokens: 13.18, css: 0 },
    { request: "receipts", day: 29, end: "finished", tokens: 9.57, css: 0 },
    { request: "receipts", day: 29, end: "finished", tokens: 14.55, css: 0 },
    { request: "plants", day: 29, end: "finished", tokens: 12.95, css: 0 },
    { request: "lending", day: 29, end: "finished", tokens: 9.79, css: 0 },
    { request: "words", day: 29, end: "finished", tokens: 10.78, css: 0 },
  ],
  earlier: [
    { request: "recipes", day: 27, end: "time", tokens: 14.60, css: 2134 },
    { request: "recipes", day: 28, end: "tokens", tokens: 15.22, css: 888 },
    { request: "signup", day: 27, end: "tokens", tokens: 15.01, css: 1842 },
    { request: "signup", day: 28, end: "tokens", tokens: 15.08, css: 1467 },
    { request: "sales", day: 27, end: "tokens", tokens: 15.21, css: 934 },
    { request: "sales", day: 28, end: "finished", tokens: 9.04, css: 904 },
    { request: "answers", day: 27, end: "tokens", tokens: 15.12, css: 1588 },
    { request: "answers", day: 28, end: "tokens", tokens: 15.00, css: 1420 },
    { request: "expenses", day: 27, end: "tokens", tokens: 15.07, css: 1142 },
    { request: "expenses", day: 28, end: "tokens", tokens: 15.05, css: 1730 },
    { request: "receipts", day: 27, end: "finished", tokens: 11.63, css: 791 },
    { request: "receipts", day: 28, end: "tokens", tokens: 15.11, css: 732 },
    { request: "plants", day: 29, end: "tokens", tokens: 15.07, css: 670 },
    { request: "plants", day: 29, end: "tokens", tokens: 15.07, css: 993 },
    { request: "lending", day: 29, end: "finished", tokens: 9.63, css: 571 },
    { request: "lending", day: 29, end: "tokens", tokens: 15.04, css: 812 },
    { request: "words", day: 29, end: "tokens", tokens: 15.07, css: 2011 },
    { request: "words", day: 29, end: "tokens", tokens: 15.16, css: 1627 },
  ],
}

/** Characters of page code and CSS together, on average for one app. */
export const characters = { kit: 48_301, earlier: 76_675 }

export const mean = (side: keyof typeof builds, of: "tokens" | "css") => builds[side].reduce((sum, b) => sum + b[of], 0) / builds[side].length
export const finished = (side: keyof typeof builds) => builds[side].filter((b) => b.end === "finished").length
/** How many per cent less the first is, to the whole number. */
export const less = (now: number, before: number) => Math.round((1 - now / before) * 100)
