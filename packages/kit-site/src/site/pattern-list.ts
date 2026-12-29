import { patternGroups } from "./pattern-groups"
import { patterns, type PageEntry } from "./registry"

/** The written pattern pages, by group, in sidebar order. Groups with no page are left out. */
export function groupedPatterns(lang: "en" | "zh") {
  return patternGroups
    .map((g) => ({
      id: g.id,
      title: g.title[lang],
      description: g.description[lang],
      pages: patterns.filter((p) => p.group === g.id),
    }))
    .filter((g) => g.pages.length)
}

export const patternTitle = (p: PageEntry, lang: "en" | "zh") => (lang === "zh" ? (p.titleZh ?? p.title) : p.title)
