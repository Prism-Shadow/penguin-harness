import * as React from "react"
import { cn } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import { strings } from "./strings"

interface Heading {
  id: string
  text: string
  level: number
  /** The heading's own lang, when it differs from the page body's (a translated section name). */
  lang?: string
}

/** Reads the rendered page's h2/h3 (marked `data-toc`) and tracks the one in view. */
/** `english`: the page is shown in English on a Chinese site, so its headings (the links) are marked lang="en". */
export function DocsToc({ deps, english }: { deps: unknown; english?: boolean }) {
  const { lang } = usePrefs()
  const [items, setItems] = React.useState<Heading[]>([])
  const [active, setActive] = React.useState<string | null>(null)

  React.useEffect(() => {
    const read = () =>
      setItems(
        [...document.querySelectorAll<HTMLElement>("[data-toc]")].map((el) => ({
          id: el.id,
          text: el.textContent ?? "",
          level: Number(el.dataset.toc),
          lang: el.getAttribute("lang") ?? undefined,
        }))
      )
    const timer = setTimeout(read, 50)
    return () => clearTimeout(timer)
    // lang: a component page's section headings change language with the site.
  }, [deps, lang])

  React.useEffect(() => {
    if (!items.length) return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting)
        if (visible[0]) setActive(visible[0].target.id)
      },
      { rootMargin: "-80px 0px -70% 0px" }
    )
    for (const i of items) {
      const el = document.getElementById(i.id)
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [items])

  if (!items.length) return null
  // An h3 is indented only under an h2 above it: a page whose list opens with h3s (Installation's
  // steps) starts flush, and its later h2 does not stick out to the left of them.
  let parent = false
  const nested = items.map((i) => {
    if (i.level === 2) parent = true
    return i.level === 3 && parent
  })
  return (
    // ui.shadcn.com's table of contents: 12.8px links 8px apart under a 24px title; the current
    // link is ink and medium, the others muted, with no rail. A long entry wraps (text-pretty)
    // rather than ending in an ellipsis.
    <nav aria-label={strings[lang].onThisPage} className="flex flex-col gap-2 px-4 text-[0.8rem] leading-[calc(20/14)]">
      <h2 className="text-muted-foreground flex h-6 items-center text-xs font-medium">{strings[lang].onThisPage}</h2>
      <ul lang={english ? "en" : undefined} className="flex flex-col gap-2">
        {items.map((i, n) => (
          <li key={`${n}-${i.id}`} className={cn(nested[n] && "pl-3")}>
            <a
              href={`#${i.id}`}
              lang={i.lang}
              className={cn(
                "block text-pretty transition-colors",
                active === i.id ? "text-foreground font-medium" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {i.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
