import * as React from "react"
import { useNavigate } from "react-router"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@prismshadow/penguin-kit"

import { blocks, categoryTitles } from "./blocks"
import { chartTypes } from "./chart-types"
import { componentZh } from "./component-zh"
import { designPages, designRoute } from "./design-pages"
import { surfaceCopy, surfaceSequence } from "./gallery"
import { patternTitle } from "./pattern-list"
import { usePrefs } from "./prefs"
import { components, docs, patterns } from "./registry"
import { mainNav } from "./site-nav"
import { strings } from "./strings"

/**
 * The search menu's ranking. Items match on their names (keywords, both languages), never on the
 * value, which is only an id: a fuzzy match over "pattern …" let "area" find every pattern. Every
 * word typed must appear in a name; a name that starts with the query ranks first, then a word
 * that starts with it, then any other place.
 */
function searchScore(_value: string, search: string, keywords?: string[]) {
  const q = search.trim().toLowerCase()
  if (!q) return 1
  const names = (keywords ?? []).map((k) => k.toLowerCase()).filter(Boolean)
  const all = names.join(" ")
  if (!q.split(/\s+/).every((w) => all.includes(w))) return 0
  if (names.some((n) => n.startsWith(q))) return 1
  if (names.some((n) => n.includes(` ${q}`))) return 0.8
  return 0.5
}

/** The site's search, opened by its row in the sidebar, the phone's button and ⌘K. */
export function SiteSearch({ open, onOpenChange: setOpen }: { open: boolean; onOpenChange: React.Dispatch<React.SetStateAction<boolean>> }) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const navigate = useNavigate()

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [setOpen])

  const go = (to: string) => {
    setOpen(false)
    navigate(to)
  }

  return (
      <CommandDialog open={open} onOpenChange={setOpen} title={t.search}>
        <Command filter={searchScore}>
        <CommandInput placeholder={t.search} />
        <CommandList>
          <CommandEmpty>{t.searchEmpty}</CommandEmpty>
          <CommandGroup heading={t.getStarted}>
            {docs.map((d) => (
              // Show the title the sidebar shows; index both, so either language finds the page.
              <CommandItem
                key={d.slug}
                value={`doc:${d.slug}`}
                keywords={[d.title, d.titleZh ?? ""]}
                onSelect={() => go(d.slug === "index" ? "/docs" : `/docs/${d.slug}`)}
              >
                {lang === "zh" ? (d.titleZh ?? d.title) : d.title}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.designGroup}>
            {designPages.map((p) => (
              <CommandItem key={p.slug} value={`design:${p.slug}`} keywords={[p.title.en, p.title.zh]} onSelect={() => go(designRoute(p.slug))}>
                {p.title[lang]}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.nav.patterns}>
            <CommandItem value="pattern:overview" keywords={["Patterns", "模式", t.patternsOverview]} onSelect={() => go("/patterns")}>
              {t.patternsOverview}
            </CommandItem>
            {patterns.map((p) => (
              <CommandItem key={p.slug} value={`pattern:${p.slug}`} keywords={[p.title, p.titleZh ?? ""]} onSelect={() => go(`/patterns/${p.slug}`)}>
                {patternTitle(p, lang)}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.pagesGroup}>
            {mainNav(lang)
              .filter((n) => !n.to.startsWith("/docs") && n.to !== "/design" && n.to !== "/patterns")
              .map((n) => (
                <CommandItem key={n.to} value={`page:${n.to}`} keywords={[n.label, ...Object.values(strings).map((s) => s.nav[n.key])]} onSelect={() => go(n.to)}>
                  {n.label}
                </CommandItem>
              ))}
          </CommandGroup>
          <CommandGroup heading={t.componentsGroup}>
            {components.map((c) => (
              // The name is API and stays English; the Chinese word is indexed too, and shown beside
              // it in Chinese (DESIGN.md R13), so 对话框 finds Dialog.
              <CommandItem
                key={c.slug}
                value={`component:${c.slug}`}
                keywords={[c.title, componentZh[c.slug] ?? ""]}
                onSelect={() => go(`/docs/components/${c.slug}`)}
              >
                {c.title}
                {lang === "zh" && componentZh[c.slug] ? <span className="text-muted-foreground">{componentZh[c.slug]}</span> : null}
              </CommandItem>
            ))}
          </CommandGroup>
          {/* Blocks by what they show, in the page language; both languages are indexed. */}
          <CommandGroup heading={t.nav.blocks}>
            {blocks.map((b) => (
              <CommandItem
                key={b.name}
                value={`block:${b.name}`}
                // The block's own name too ("login", "landing hero"): the description may not say it.
                keywords={[b.name, b.name.replace(/-/g, " "), b.meta.description.en, b.meta.description.zh, categoryTitles[b.meta.category].en, categoryTitles[b.meta.category].zh]}
                onSelect={() => go(`/blocks/${b.meta.category}#${b.name}`)}
              >
                {b.meta.description[lang]}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.nav.gallery}>
            {surfaceSequence.map((s) => (
              <CommandItem
                key={s.id}
                value={`gallery:${s.id}`}
                keywords={[s.id, surfaceCopy[s.id].title.en, surfaceCopy[s.id].title.zh]}
                onSelect={() => go(`/gallery/${s.id}`)}
              >
                {surfaceCopy[s.id].title[lang]}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.nav.charts}>
            {chartTypes.map((c) => (
              <CommandItem key={c.id} value={`chart:${c.id}`} keywords={[c.label.en, c.label.zh]} onSelect={() => go(`/charts/${c.id}`)}>
                {c.label[lang]}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
        </Command>
      </CommandDialog>
  )
}

