import * as React from "react"
import { Link, useLocation } from "react-router"
import { cn, useSidebar } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import { isCurrent, sectionTree, type SectionKey } from "./site-nav"

/** The pages of a place in a row over the page, while the sidebar that lists them is away: on a phone, and folded. */
export function SectionChoice({ section, label }: { section: SectionKey; label: string }) {
  const { lang } = usePrefs()
  const { pathname } = useLocation()
  const { state, isMobile } = useSidebar()
  // The page that is open stands in the row where it can be seen, as near the middle as the row goes.
  const row = React.useCallback(
    (nav: HTMLElement | null) => {
      const here = nav?.querySelector<HTMLElement>('[aria-current="page"]')
      if (!nav || !here || !pathname) return
      const [a, box] = [here.getBoundingClientRect(), nav.getBoundingClientRect()]
      nav.scrollLeft += a.left + a.width / 2 - box.left - box.width / 2
    },
    [pathname]
  )
  if (state === "expanded" && !isMobile) return null
  return (
    <nav ref={row} aria-label={label} className="scroll-fade-x -mx-1 mb-6 flex gap-1 overflow-x-auto px-1 pb-1">
      {sectionTree(section, lang).pages.map((p) => {
        const here = isCurrent(p, pathname)
        return (
          <Link
            key={p.to}
            to={p.to}
            aria-current={here ? "page" : undefined}
            className={cn("kit-nav-link shrink-0 rounded-md px-2.5 py-1.5 text-base whitespace-nowrap transition-colors", here ? "font-medium" : "text-muted-foreground hover:text-foreground")}
          >
            {p.title}
          </Link>
        )
      })}
    </nav>
  )
}
