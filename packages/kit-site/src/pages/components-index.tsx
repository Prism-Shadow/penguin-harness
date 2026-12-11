import { Link } from "react-router"

import { componentGroups } from "../site/component-groups"
import { usePrefs } from "../site/prefs"
import { components, type PageEntry } from "../site/registry"
import { strings } from "../site/strings"

export function ComponentsIndex() {
  const { lang } = usePrefs()
  const t = strings[lang]
  const bySlug = new Map(components.map((c) => [c.slug, c]))
  const grouped = new Set(componentGroups.flatMap((g) => g.slugs))
  const groups = [
    ...componentGroups.map((g) => ({
      id: g.id,
      title: g.title[lang],
      items: g.slugs.map((s) => bySlug.get(s)).filter((c): c is PageEntry => c !== undefined),
    })),
    { id: "other", title: lang === "zh" ? "其他" : "Other", items: components.filter((c) => !grouped.has(c.slug)) },
  ].filter((g) => g.items.length)

  return (
    <div className="min-w-0 flex-1 py-8 lg:py-10" data-page="components">
      <h1 className="font-heading text-3xl font-semibold tracking-tight">{t.nav.components}</h1>
      <p className="text-muted-foreground mt-2 text-base">
        {lang === "zh"
          ? `共 ${components.length} 个组件，API 与 shadcn/ui 的 Base UI 版本一致。`
          : `${components.length} components, with the API of shadcn/ui on Base UI.`}
      </p>
      {groups.map((g) => (
        <section key={g.id} aria-labelledby={`group-${g.id}`} className="mt-10">
          <h2 id={`group-${g.id}`} className="font-heading text-base font-semibold">
            {g.title}
          </h2>
          <ul className="mt-3 grid grid-cols-1 gap-x-8 gap-y-1 sm:grid-cols-2">
            {g.items.map((c) => (
              <li key={c.slug}>
                <Link
                  to={`/docs/components/${c.slug}`}
                  className="hover:bg-muted/60 -mx-2 flex flex-col gap-0.5 rounded-md px-2 py-2 transition-colors"
                >
                  <span className="text-foreground text-[15px] font-medium">{c.title}</span>
                  {c.description ? (
                    <span
                      lang={lang === "zh" && !c.descriptionZh ? "en" : undefined}
                      className="text-muted-foreground line-clamp-2 text-sm text-pretty"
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
  )
}
