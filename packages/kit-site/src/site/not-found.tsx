import * as React from "react"
import { Link } from "react-router"
import { buttonVariants, cn } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import { strings } from "./strings"

/**
 * The site's 404, as on ui.shadcn.com: inside the site chrome (header, sidebar where the section has
 * one, footer), one line on what happened and the ways back. Every route that cannot find its page
 * (an unknown URL, docs or design slug, block category) renders this, never the raw slug.
 */
export function NotFound({ className }: { className?: string }) {
  const { lang } = usePrefs()
  const t = strings[lang]
  React.useEffect(() => {
    // Runs after DocumentTitle (an earlier sibling of the routes), so the tab names the 404 too.
    document.title = `${t.notFound.title} – ${t.siteName}`
  }, [t])
  return (
    <div
      className={cn("flex min-h-[60vh] flex-1 flex-col items-center justify-center gap-3 px-6 py-20 text-center", className)}
      data-page="not-found"
    >
      <p className="text-muted-foreground font-mono text-sm tabular-nums">404</p>
      <h1 className="font-heading text-3xl font-semibold tracking-tight">{t.notFound.title}</h1>
      <p className="text-muted-foreground max-w-md text-base text-pretty">{t.notFound.body}</p>
      <div className="flex flex-wrap justify-center gap-2 pt-3">
        <Link to="/docs" className={buttonVariants()}>
          {t.notFound.docs}
        </Link>
        <Link to="/docs/components" className={buttonVariants({ variant: "secondary" })}>
          {t.notFound.components}
        </Link>
      </div>
    </div>
  )
}
