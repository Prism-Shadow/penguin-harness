import { Link } from "react-router"

import { groupedComponents } from "../site/component-list"
import { usePrefs } from "../site/prefs"
import { components } from "../site/registry"
import { strings } from "../site/strings"

export function ComponentsIndex() {
  const { lang } = usePrefs()
  const t = strings[lang]
  const groups = groupedComponents(lang)

  return (
    // A wide page: the shared gutter and title line (app.css), left-aligned, up to 72rem.
    <div className="min-w-0 flex-1 px-(--site-page-px) pt-(--site-page-pt) pb-8 lg:pb-10" data-page="components">
      <div className="max-w-[72rem]">
      <h1 className="font-heading text-3xl font-semibold tracking-tight">{t.nav.components}</h1>
      <p className="text-muted-foreground mt-2 text-base">
        {lang === "zh"
          ? `共 ${components.length} 个组件。shadcn/ui 也有的，API 与它的 Base UI 版本相同。`
          : `${components.length} components. Where shadcn/ui has one too, the API is the same as its Base UI version.`}
      </p>
      {groups.map((g) => (
        <section key={g.id} aria-labelledby={`group-${g.id}`} className="mt-10">
          <h2 id={`group-${g.id}`} className="font-heading text-base font-semibold">
            {g.title}
          </h2>
          <ul className="mt-3 grid grid-cols-1 gap-x-8 gap-y-1 sm:grid-cols-2">
            {g.pages.map((c) => (
              <li key={c.slug}>
                <Link
                  to={`/docs/components/${c.slug}`}
                  className="hover:bg-muted/60 -mx-2 flex flex-col gap-0.5 rounded-md px-2 py-2 transition-colors"
                >
                  <span className="text-foreground text-[0.9375rem] font-medium">{c.title}</span>
                  {c.description ? (
                    <span
                      lang={lang === "zh" && !c.descriptionZh ? "en" : undefined}
                      className="text-muted-foreground text-sm text-pretty"
                    >
                      {lang === "zh" ? (c.descriptionZh ?? c.description) : c.description}
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      </div>
    </div>
  )
}
