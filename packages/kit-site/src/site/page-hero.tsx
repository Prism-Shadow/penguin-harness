import * as React from "react"
import { Link } from "react-router"
import { Badge } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"

const announcement = {
  en: "New: the agent skill and llms.txt",
  zh: "新增：Agent 技能与 llms.txt",
}

/**
 * The hero ui.shadcn.com opens its home, /blocks, /charts and /colors with: an announcement link,
 * a centred title and lead, and the page's two actions.
 */
export function PageHero({ title, lead, actions }: { title: React.ReactNode; lead: React.ReactNode; actions?: React.ReactNode }) {
  const { lang } = usePrefs()
  return (
    <section className="mx-auto flex w-full max-w-[1400px] flex-col items-center px-4 pt-10 pb-8 text-center md:px-6 md:pt-20">
      <Badge variant="secondary" className="mb-5" render={<Link to="/docs/skills" />}>
        {announcement[lang]}
      </Badge>
      <h1 className="font-heading kit-display max-w-3xl text-3xl font-semibold sm:text-4xl tracking-tight text-balance [word-break:keep-all] md:text-5xl">
        {title}
      </h1>
      <p className="text-muted-foreground mt-4 max-w-2xl text-[15px] text-pretty sm:text-base md:text-lg">{lead}</p>
      {actions ? <div className="mt-6 flex flex-wrap justify-center gap-2">{actions}</div> : null}
    </section>
  )
}
