import { Link } from "react-router"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { buttonVariants } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import type { neighbours } from "./site-nav"
import { strings } from "./strings"

/** The page before and the page after, at the foot. Each link takes at most half the row, and a long label wraps. */
export function Pager({ prev, next }: ReturnType<typeof neighbours>) {
  const { lang } = usePrefs()
  if (!prev && !next) return null
  return (
    <nav aria-label={strings[lang].pager} className="mt-12 flex min-h-16 items-center justify-between gap-2">
      {prev ? (
        <Link to={prev.to} className={buttonVariants({ variant: "secondary", size: "sm", className: "max-w-[calc(50%-0.25rem)]! text-left" })}>
          <ChevronLeftIcon data-icon="inline-start" />
          {prev.title}
        </Link>
      ) : (
        <span />
      )}
      {next ? (
        <Link to={next.to} className={buttonVariants({ variant: "secondary", size: "sm", className: "max-w-[calc(50%-0.25rem)]! text-right" })}>
          {next.title}
          <ChevronRightIcon data-icon="inline-end" />
        </Link>
      ) : null}
    </nav>
  )
}
