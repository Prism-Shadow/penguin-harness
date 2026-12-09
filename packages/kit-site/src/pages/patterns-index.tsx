import { Link } from "react-router"

import { groupedPatterns, patternTitle } from "../site/patterns-nav"
import { usePrefs } from "../site/prefs"
import { patterns } from "../site/registry"
import { strings } from "../site/strings"

/**
 * /patterns: the written pattern pages by group (Basics, General, Agent), laid out like the
 * component index. Only pages that exist are listed; a planned page has no entry until it is written.
 */
export function PatternsIndex() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <div className="min-w-0 flex-1 px-4 py-8 md:px-0 lg:py-10" data-page="patterns">
      <div className="mx-auto w-full max-w-[40rem] xl:mx-0 xl:max-w-none">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">{t.nav.patterns}</h1>
        <p className="text-muted-foreground mt-2 max-w-[40rem] text-base text-pretty">{t.patternsIntro(patterns.length)}</p>
        {groupedPatterns(lang).map((g) => (
          <section key={g.id} aria-labelledby={`group-${g.id}`} className="mt-10">
            <h2 id={`group-${g.id}`} className="font-heading text-base font-semibold">
              {g.title}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm text-pretty">{g.description}</p>
            <ul className="mt-3 grid grid-cols-1 gap-x-8 gap-y-1 sm:grid-cols-2">
              {g.pages.map((p) => {
                const description = lang === "zh" ? (p.descriptionZh ?? p.description) : p.description
                return (
                  <li key={p.slug}>
                    <Link
                      to={`/patterns/${p.slug}`}
                      className="hover:bg-muted/60 -mx-2 flex flex-col gap-0.5 rounded-md px-2 py-2 transition-colors"
                    >
                      <span className="text-foreground text-[15px] font-medium">{patternTitle(p, lang)}</span>
                      {description ? (
                        <span className="text-muted-foreground line-clamp-2 text-sm text-pretty">{description}</span>
                      ) : null}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
