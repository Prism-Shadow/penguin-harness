import type { KubaiIconComponent } from "kubai-icons-react"
import { BlocksIcon, BookOpenIcon, ChartBarIcon, ImageIcon, LayoutDashboardIcon, PaletteIcon, WorkflowIcon } from "kubai-icons-react"

import { blockCategories, blocks, categoryTitles } from "./blocks"
import { chartTypes } from "./chart-types"
import { groupedComponents } from "./component-list"
import { designGroups, designPages, designRoute } from "./design-pages"
import { SURFACE_GROUPS, groupTitles, surfaceCopy, surfaceSequence } from "./gallery"
import { groupedPatterns, patternTitle } from "./pattern-list"
import type { Lang } from "./prefs"
import { components, docs, patterns } from "./registry"
import { strings } from "./strings"

export type SectionKey = "docs" | "components" | "patterns" | "blocks" | "charts" | "gallery" | "design"

/** Every chart's file, counted and never loaded here. */
const chartFiles = Object.keys(import.meta.glob("../charts/*.tsx"))

/**
 * The site's places, in the order the sidebar lists them. Each has its own colour, and a count where the
 * place is a collection. A new colour stays apart from the two beside it.
 */
const sections: { key: SectionKey; to: string; icon: KubaiIconComponent; color: string; count?: number }[] = [
  { key: "docs", to: "/docs", icon: BookOpenIcon, color: "#14B8A6" },
  { key: "components", to: "/docs/components", icon: BlocksIcon, color: "#3B82F6", count: components.length },
  { key: "patterns", to: "/patterns", icon: WorkflowIcon, color: "#F59E0B", count: patterns.length },
  { key: "blocks", to: "/blocks", icon: LayoutDashboardIcon, color: "#8B5CF6", count: blocks.length },
  { key: "charts", to: "/charts", icon: ChartBarIcon, color: "#22C55E", count: chartFiles.length },
  { key: "gallery", to: "/gallery", icon: ImageIcon, color: "#0EA5E9", count: surfaceSequence.length },
  { key: "design", to: "/design", icon: PaletteIcon, color: "#EC4899" },
]

/** Colors, tokens and motion are pages of Design. */
export function mainNav(lang: Lang) {
  return sections.map((s) => ({ ...s, label: strings[lang].nav[s.key] }))
}

const within = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`)

/** Which place a page belongs to; none for the home page. Components lie under /docs and are a place of their own. */
export function sectionOf(pathname: string): SectionKey | null {
  if (within(pathname, "/docs/components")) return "components"
  return sections.find((s) => within(pathname, s.to))?.key ?? null
}

export interface NavPage {
  to: string
  title: string
  count?: number
}
export interface NavFolder {
  id: string
  title: string
  pages: NavPage[]
}

/** What the sidebar lists under a place: loose pages first, then folders. The home page shows the components. */
export function sectionTree(key: SectionKey, lang: Lang): { pages: NavPage[]; folders: NavFolder[] } {
  const t = strings[lang]
  const overview = (to: string) => ({ to, title: t.patternsOverview })
  switch (key) {
    case "docs":
      return {
        pages: docs.map((d) => ({ to: d.slug === "index" ? "/docs" : `/docs/${d.slug}`, title: lang === "zh" ? (d.titleZh ?? d.title) : d.title })),
        folders: [],
      }
    case "components":
      return {
        pages: [],
        folders: groupedComponents(lang).map((g) => ({
          id: g.id,
          title: g.title,
          pages: g.pages.map((c) => ({ to: `/docs/components/${c.slug}`, title: c.title })),
        })),
      }
    case "patterns":
      return {
        pages: [overview("/patterns")],
        folders: groupedPatterns(lang).map((g) => ({
          id: g.id,
          title: g.title,
          pages: g.pages.map((p) => ({ to: `/patterns/${p.slug}`, title: patternTitle(p, lang) })),
        })),
      }
    case "blocks":
      return {
        pages: blockCategories
          .map((c) => ({
            to: c === "featured" ? "/blocks" : `/blocks/${c}`,
            title: categoryTitles[c][lang],
            count: blocks.filter((b) => (c === "featured" ? b.meta.featured : b.meta.category === c)).length,
          }))
          .filter((c) => c.count > 0),
        folders: [],
      }
    case "charts":
      return {
        pages: chartTypes.map((c, i) => ({
          to: i === 0 ? "/charts" : `/charts/${c.id}`,
          title: c.label[lang],
          count: chartFiles.filter((f) => f.startsWith(`../charts/${c.id}-`)).length,
        })),
        folders: [],
      }
    case "gallery":
      return {
        pages: [overview("/gallery")],
        folders: SURFACE_GROUPS.map((g) => ({
          id: g.id,
          title: groupTitles[g.id][lang],
          pages: g.surfaces.map((s) => ({ to: `/gallery/${s.id}`, title: surfaceCopy[s.id].title[lang] })),
        })),
      }
    case "design": {
      const pages = (slugs: string[]) =>
        slugs.flatMap((slug) => {
          const p = designPages.find((x) => x.slug === slug)
          return p ? [{ to: designRoute(slug), title: p.title[lang] }] : []
        })
      return {
        pages: designGroups.filter((g) => !g.title).flatMap((g) => pages(g.slugs)),
        folders: designGroups.flatMap((g) => (g.title ? [{ id: g.id, title: g.title[lang], pages: pages(g.slugs) }] : [])),
      }
    }
  }
}

/** Whether a sidebar row is the page that is open. The first chart type stands at both of its addresses. */
export const isCurrent = (page: NavPage, pathname: string) =>
  page.to === pathname || (page.to === "/charts" && pathname === `/charts/${chartTypes[0].id}`)
