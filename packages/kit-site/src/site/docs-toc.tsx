import * as React from "react"
import { cn } from "@prismshadow/penguin-kit"

import { useNavigate } from "react-router"

import { pageScroller } from "./page-scroller"
import { usePrefs } from "./prefs"
import { strings } from "./strings"

interface Heading {
  id: string
  text: string
  level: number
  /** The heading's own lang, when it differs from the page body's (a translated section name). */
  lang?: string
}

/** Reads the rendered page's h2/h3 (marked `data-toc`) and tracks the one being read. */
/** `english`: the page is shown in English on a Chinese site, so its headings (the links) are marked lang="en". */
export function DocsToc({ deps, english }: { deps: unknown; english?: boolean }) {
  const { lang } = usePrefs()
  const navigate = useNavigate()
  const [items, setItems] = React.useState<Heading[]>([])
  const [active, setActive] = React.useState<string | null>(null)
  // The entry last clicked: near the page's end its heading may never reach the reading line, so it
  // stays current while its heading is on screen, until the reader scrolls some other way.
  const clicked = React.useRef<string | null>(null)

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

  // The current entry is the last heading at or above the reading line (where a heading lands after
  // a jump: scroll-mt-6), worked out from positions on every scroll, so a jump that skips sections
  // (Home, the logo link) lands on the right one. Above the first heading it is the first entry; at
  // the page's end it is the last, even when that heading never reaches the line.
  React.useEffect(() => {
    const page = pageScroller()
    if (!items.length || !page) return
    let frame = 0
    const update = () => {
      frame = 0
      const edge = page.getBoundingClientRect().top
      const pinned = clicked.current && document.getElementById(clicked.current)
      if (pinned) {
        const top = pinned.getBoundingClientRect().top - edge
        if (top >= -1 && top < page.clientHeight) {
          setActive(clicked.current)
          return
        }
        clicked.current = null
      }
      const first = document.getElementById(items[0].id)
      const line = (first && parseFloat(getComputedStyle(first).scrollMarginTop)) || 24
      if (page.scrollTop > 0 && page.scrollTop + page.clientHeight >= page.scrollHeight - 2) {
        setActive(items[items.length - 1].id)
        return
      }
      let current = items[0].id
      for (const i of items) {
        const el = document.getElementById(i.id)
        if (!el) continue
        if (el.getBoundingClientRect().top - edge <= line + 1) current = i.id
        else break
      }
      setActive(current)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const release = () => {
      clicked.current = null
    }
    update()
    page.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule, { passive: true })
    for (const type of ["wheel", "touchstart", "keydown"] as const) window.addEventListener(type, release, { passive: true })
    return () => {
      if (frame) cancelAnimationFrame(frame)
      page.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      for (const type of ["wheel", "touchstart", "keydown"] as const) window.removeEventListener(type, release)
    }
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
              onClick={(e) => {
                // The page's own box goes there. The browser's jump would move every box around it too.
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
                  e.preventDefault()
                  void navigate({ hash: i.id })
                }
                clicked.current = i.id
                setActive(i.id)
              }}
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
