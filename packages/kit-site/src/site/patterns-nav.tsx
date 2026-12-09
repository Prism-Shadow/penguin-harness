import { SideLink } from "./docs-sidebar"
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
    <nav aria-label={t.patternsNav} className="flex flex-col gap-4">
      <section>
        <h2 className="text-muted-foreground mb-1 px-2 text-xs font-medium">{t.nav.patterns}</h2>
        <div className="flex flex-col gap-0.5">
          <SideLink to="/patterns">{t.patternsOverview}</SideLink>
        </div>
      </section>
      {groupedPatterns(lang).map((g) => (
        <section key={g.id}>
          <h2 className="text-muted-foreground mb-1 px-2 text-xs font-medium">{g.title}</h2>
          <div className="flex flex-col gap-0.5">
            {g.pages.map((p) => (
              <SideLink key={p.slug} to={`/patterns/${p.slug}`}>
                {patternTitle(p, lang)}
              </SideLink>
            ))}
          </div>
        </section>
      ))}
    </nav>
  )
}
