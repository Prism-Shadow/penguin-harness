import * as React from "react"
import { useLocation } from "react-router"

import { categoryTitles } from "./blocks"
import { chartTypes } from "./chart-types"
import { usePrefs } from "./prefs"
import { designPages } from "./design-pages"
import { surfaceCopy, surfaceSequence } from "./gallery"
import { components, docs, patterns } from "./registry"
import { strings } from "./strings"

/** "name-like-this" → "Name like this", for routes whose title is their slug. */
const fromSlug = (slug: string) => slug.charAt(0).toUpperCase() + slug.slice(1).replace(/-/g, " ")

/** The page part of the document title for a route, in the reader's language. */
export function pageTitle(pathname: string, lang: "en" | "zh"): string | null {
  const t = strings[lang]
  const parts = pathname.replace(/\/+$/, "").split("/").filter(Boolean)
  const [first, second, third] = parts
  const doc = (slug: string) => {
    const d = docs.find((x) => x.slug === slug)
    return d ? (lang === "zh" ? (d.titleZh ?? d.title) : d.title) : null
  }
  if (!first) return null
  if (first === "docs") {
    if (!second) return doc("index") ?? t.nav.docs
    if (second === "components") {
      // A component's name is API: English in both languages.
      if (!third) return t.nav.components
      return components.find((c) => c.slug === third)?.title ?? fromSlug(third)
    }
    return doc(second) ?? fromSlug(second)
  }
  if (first === "design") {
    const page = designPages.find((p) => p.slug === (second ?? "index"))
    if (!second) return t.nav.design
    return `${page ? page.title[lang] : fromSlug(second)} – ${t.nav.design}`
  }
  if (first === "patterns") {
    const p = second ? patterns.find((x) => x.slug === second) : undefined
    if (!second) return t.nav.patterns
    return `${p ? (lang === "zh" ? (p.titleZh ?? p.title) : p.title) : fromSlug(second)} – ${t.nav.patterns}`
  }
  if (first === "gallery") {
    if (!second) return t.nav.gallery
    const s = surfaceSequence.find((x) => x.id === second)
    return `${s ? surfaceCopy[s.id].title[lang] : fromSlug(second)} – ${t.nav.gallery}`
  }
  if (first === "charts" && second) return `${chartTypes.find((c) => c.id === second)?.label[lang] ?? fromSlug(second)} – ${t.nav.charts}`
  if (first === "blocks" && second) return `${categoryTitles[second as keyof typeof categoryTitles]?.[lang] ?? fromSlug(second)} – ${t.nav.blocks}`
  const nav = t.nav as Record<string, string>
  if (first in nav) return second ? `${fromSlug(second)} – ${nav[first]}` : nav[first]
  if (first === "stress") return second ? `${second} – Stress` : "Stress"
  if (first === "view") return parts.slice(1).join("/")
  return null
}

/** Sets document.title per route, before the page takes the focus: "<Page> – Penguin Kit", or the site name alone on the home page. */
export function DocumentTitle() {
  const { pathname } = useLocation()
  const { lang } = usePrefs()
  const site = strings[lang].siteName
  React.useLayoutEffect(() => {
    const page = pageTitle(pathname, lang)
    document.title = page ? `${page} – ${site}` : site
  }, [pathname, lang, site])
  return null
}
