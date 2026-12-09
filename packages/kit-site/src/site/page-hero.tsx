import * as React from "react"
import { Link } from "react-router"
import { Badge, cn } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"

const announcement = {
  en: "New: the agent skill and llms.txt",
  zh: "新增：Agent 技能与 llms.txt",
}

/**
 * The hero ui.shadcn.com opens its home, /blocks, /charts and /colors with: an announcement pill, a
 * centred title, an optional lead, and the page's two actions (36px, `size="lg"`). The title is
 * 48px from md on a 1.1 line, tracked −0.05em (DESIGN.md, Display; 0 under :lang(zh)); the lead is
 * ink, up to 42rem wide, so a one-sentence lead wraps to two balanced lines instead of one
 * 135-character line. A Chinese title is set at 500: at 48px PingFang's 600 reads a step heavier
 * than Geist's.
 */
export function PageHero({ title, lead, actions }: { title: React.ReactNode; lead?: React.ReactNode; actions?: React.ReactNode }) {
  const { lang } = usePrefs()
  return (
    <section className="mx-auto flex w-full max-w-[1400px] flex-col items-center gap-2 px-6 py-8 text-center md:py-16 lg:py-20 xl:gap-4">
      <Badge variant="secondary" render={<Link to="/docs/skills" />}>
        {announcement[lang]}
      </Badge>
      <h1 className="font-heading max-w-3xl text-3xl leading-[1.15] font-semibold tracking-tight text-balance [word-break:keep-all] sm:text-4xl md:text-5xl md:leading-[1.1] md:tracking-tighter [&:lang(zh)]:font-medium">
        {title}
      </h1>
      {lead ? <p className="text-foreground max-w-2xl text-base text-balance sm:text-lg">{lead}</p> : null}
      {actions ? <div className={cn("flex flex-wrap justify-center gap-2", lead ? "pt-2" : "pt-4")}>{actions}</div> : null}
    </section>
  )
}
