import * as React from "react"
import { cn } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import { strings } from "./strings"

interface Heading {
  id: string
  text: string
  level: number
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
        }))
      )
    const timer = setTimeout(read, 50)
    return () => clearTimeout(timer)
  }, [deps])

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
  return (
    <nav aria-label={strings[lang].onThisPage} className="text-[13px]">
      <h2 className="text-muted-foreground mb-2 text-xs font-medium">{strings[lang].onThisPage}</h2>
      <ul lang={english ? "en" : undefined} className="flex flex-col gap-1.5">
        {items.map((i, n) => (
          <li key={`${n}-${i.id}`} className={cn(i.level === 3 && "pl-3")}>
            <a
              href={`#${i.id}`}
              className={cn(
                "block truncate transition-colors",
                active === i.id ? "text-foreground" : "text-muted-foreground hover:text-foreground"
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
