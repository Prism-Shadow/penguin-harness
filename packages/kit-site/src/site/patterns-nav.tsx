import { SideGroup, SideLink, SideNav } from "./docs-sidebar"
import { patternGroups } from "./pattern-groups"
import { usePrefs } from "./prefs"
import { patterns, type PageEntry } from "./registry"
import { strings } from "./strings"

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

/** The Patterns section's sidebar: the overview, then each group's pages. */
export function PatternsNav() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <SideNav label={t.patternsNav}>
      <SideGroup title={t.nav.patterns}>
        <SideLink to="/patterns">{t.patternsOverview}</SideLink>
      </SideGroup>
      {groupedPatterns(lang).map((g) => (
        <SideGroup key={g.id} title={g.title}>
          {g.pages.map((p) => (
            <SideLink key={p.slug} to={`/patterns/${p.slug}`}>
              {patternTitle(p, lang)}
            </SideLink>
          ))}
        </SideGroup>
      ))}
    </SideNav>
  )
}
