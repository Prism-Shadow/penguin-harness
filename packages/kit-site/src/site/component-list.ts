import { componentGroups } from "./component-groups"
import { components, type PageEntry } from "./registry"

/** Every component's page by group, as the index and the sidebar list them. A page no group names stands under "Other". */
export function groupedComponents(lang: "en" | "zh") {
  const bySlug = new Map(components.map((c) => [c.slug, c]))
  const grouped = new Set(componentGroups.flatMap((g) => g.slugs))
  return [
    ...componentGroups.map((g) => ({
      id: g.id,
      title: g.title[lang],
      pages: g.slugs.map((s) => bySlug.get(s)).filter((c): c is PageEntry => c !== undefined),
    })),
    { id: "other", title: lang === "zh" ? "其他" : "Other", pages: components.filter((c) => !grouped.has(c.slug)) },
  ].filter((g) => g.pages.length)
}
