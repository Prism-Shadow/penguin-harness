import { Link } from "react-router"

import { ThumbArt } from "../site/pattern-art"
import { groupedPatterns, patternTitle } from "../site/patterns-nav"
import { usePrefs } from "../site/prefs"
import { strings } from "../site/strings"

/**
 * /patterns: a card per written pattern page, under the sidebar's group headings and in its order,
 * each with a small picture of the pattern (src/site/pattern-art.tsx), its name and what it covers.
 * A planned page has no card until it is written.
 */
export function PatternsIndex() {
  const { lang } = usePrefs()
  const t = strings[lang]
  const groups = groupedPatterns(lang)
  return (
    // A wide page: the shared gutter and title line (app.css), left-aligned, up to 72rem.
    <div className="min-w-0 flex-1 px-(--site-page-px) pt-(--site-page-pt) pb-8 lg:pb-10" data-page="patterns">
      <div className="w-full max-w-[72rem]">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">{t.nav.patterns}</h1>
        {groups.map((g) => (
          <section key={g.id} aria-labelledby={`group-${g.id}`} className="mt-10 first-of-type:mt-8">
            <h2 id={`group-${g.id}`} className="font-heading text-base font-semibold">
              {g.title}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm text-pretty">{g.description}</p>
            {/* Two columns until xl: beside the sidebar at 1024 a third would leave a card
                narrower than its picture and the 16px round it. */}
            <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {g.pages.map((p) => {
                const covers = lang === "zh" ? (p.coversZh ?? p.covers) : p.covers
                return (
                  <li key={p.slug} className="min-w-0">
                    <Link
                      to={`/patterns/${p.slug}`}
                      className="group bg-card hover:bg-muted/40 flex h-full flex-col overflow-hidden rounded-xl border transition-colors"
                    >
                      <span
                        aria-hidden="true"
                        inert
                        // One picture recipe for every card (app.css, .kit-thumb): a 176 × 132 frame
                        // with the drawing centred in it, 20px above and below at every card width.
                        className="kit-thumb bg-muted/40 flex items-center justify-center overflow-hidden border-b px-4 py-5"
                      >
                        <ThumbArt name={p.slug} />
                      </span>
                      <span className="flex flex-col gap-1 p-4">
                        <span className="text-foreground text-[15px] font-medium">{patternTitle(p, lang)}</span>
                        {covers ? <span className="text-muted-foreground text-sm text-pretty">{covers}</span> : null}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        <p className="text-muted-foreground mt-10 text-sm text-pretty">
          {t.patternsAgents}
          {lang === "en" ? " " : null}
          <a href="/patterns.md" className="text-foreground font-mono underline underline-offset-4">
            patterns.md
          </a>
        </p>
      </div>
    </div>
  )
}
