import type { Lang } from "../site/prefs"

const line: Record<Lang, [string, string]> = {
  en: ["Read ", " and use Penguin Kit to build this app: "],
  zh: ["读一下 ", "，用 Penguin Kit 做这个应用："],
}

/** What the reader gives their coding agent: where this site's guide is, and what they wish for. */
export const sentenceFor = (lang: Lang, origin: string, wish: string) => `${line[lang][0]}${origin}skills.md${line[lang][1]}${wish}`
