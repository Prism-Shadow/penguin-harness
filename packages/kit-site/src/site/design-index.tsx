import { Link } from "react-router"

import { designGroups, designPages, designRoute } from "./design-pages"
import { usePrefs } from "./prefs"

/**
 * The overview's list of pages, by sidebar group: each page's title and description on a ruled row,
 * as ui.shadcn.com's component index lists its pages, so the whole section reads in one column.
 */
export function DesignIndex() {
  const { lang } = usePrefs()
  return (
    <div className="my-6 flex flex-col gap-8" data-design-index>
      {designGroups.map((g) => {
        const pages = g.slugs.filter((s) => s !== "index").map((s) => designPages.find((p) => p.slug === s)).filter((p) => !!p)
        if (!pages.length) return null
        return (
          <section key={g.id} aria-labelledby={g.title ? `design-index-${g.id}` : undefined}>
            {g.title ? (
              <h2 id={`design-index-${g.id}`} className="text-muted-foreground mb-1 text-sm font-medium">
                {g.title[lang]}
              </h2>
            ) : null}
            <ul className="divide-y">
              {pages.map((p) => (
                <li key={p.slug}>
                  <Link
                    to={designRoute(p.slug)}
                    className="hover:bg-accent -mx-3 flex flex-col gap-0.5 rounded-lg px-3 py-3 transition-colors"
                  >
                    <span className="font-medium">{p.title[lang]}</span>
                    <span className="text-muted-foreground text-sm text-pretty">{p.description[lang]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
