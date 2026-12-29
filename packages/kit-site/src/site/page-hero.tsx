import * as React from "react"

/**
 * How a wide page (/blocks, /charts, /gallery) opens: its title and one sentence at the start edge,
 * and its actions beside them, under them where the page is narrow. A Chinese title breaks only at
 * the phrases its page marks with <wbr>.
 */
export function PageHero({ title, lead, actions }: { title: React.ReactNode; lead?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 px-(--site-page-px) pt-(--site-page-pt) pb-8">
      <div className="min-w-0">
        <h1 className="font-heading text-3xl font-semibold tracking-tight text-balance [word-break:keep-all]">{title}</h1>
        {lead ? <p className="text-muted-foreground mt-2 max-w-2xl text-base text-pretty">{lead}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  )
}
