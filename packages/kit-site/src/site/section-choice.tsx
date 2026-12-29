import { Link, useLocation } from "react-router"
import { cn, useSidebar } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import { isCurrent, sectionTree, type SectionKey } from "./site-nav"

/** The pages of a place in a row over the page, while the sidebar that lists them is away: on a phone, and folded. */
export function SectionChoice({ section, label }: { section: SectionKey; label: string }) {
  const { lang } = usePrefs()
  const { pathname } = useLocation()
  const { state, isMobile } = useSidebar()
  if (state === "expanded" && !isMobile) return null
  return (
    <nav aria-label={label} className="scroll-fade-x -mx-1 mb-6 flex gap-1 overflow-x-auto px-1 pb-1">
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
