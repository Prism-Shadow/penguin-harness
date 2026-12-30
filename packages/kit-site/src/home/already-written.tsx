import * as React from "react"
import { cn } from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "../site/prefs"
import { type AppName, linesOf } from "./app-lines"
import { useInSight } from "./app-place"
import { Title } from "./words"

/** In the order of the page. */
const APPS: AppName[] = ["alarm", "florist", "wall", "darkroom", "menu", "roast"]
const ROWS = APPS.map((app) => ({ app, ...linesOf(app) }))
/** The longest bar leaves room for its number. */
const TOP = Math.max(...ROWS.map((row) => row.kit))

const copy = {
  en: {
    title: "Saves tokens: |most of it is |already written.",
    text: "Every line an Agent writes takes tokens. What the kit has, it only has to import.",
    wrote: "Written by the Agent",
    kit: "Already there, in the kit",
    apps: { alarm: "Alarm at night", florist: "Florist", wall: "Climbing gym", darkroom: "Darkroom", menu: "Kitchen", roast: "Coffee roastery" },
    lines: (n: number) => `${n.toLocaleString("en")} lines`,
  },
  zh: {
    title: "省 token，|省在不用写。",
    text: "Agent 每写一行都要花 token。组件库里有的，它导入就能用。",
    wrote: "Agent 写的",
    kit: "现成的，不用写",
    apps: { alarm: "夜里报警", florist: "花店", wall: "岩馆", darkroom: "暗房", menu: "饭馆", roast: "咖啡烘焙" },
    lines: (n: number) => `${n.toLocaleString("en")} 行`,
  },
} satisfies Record<Lang, unknown>

const BAR = "h-full origin-left scale-x-0 transition-[scale] duration-(--duration-spring-expressive-slow) ease-(--ease-spring-effects-slow) group-data-grown/lines:scale-x-100 motion-reduce:scale-x-100 motion-reduce:transition-none rtl:origin-right"

/** Why the kit saves tokens, drawn from this page's own apps: what an Agent wrote for each, and what stood ready. */
export function AlreadyWritten() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const place = React.useRef<HTMLUListElement>(null)
  const seen = useInSight(place, 0.3)
  const [grown, setGrown] = React.useState(false)
  if (seen && !grown) setGrown(true)
  const wide = (lines: number) => ({ width: `calc((100% - 6.5rem) * ${lines / TOP})` })
  return (
    <section className="px-(--site-page-px) pt-24 @5xl/page:pt-40" data-tokens>
      <div className="grid grid-cols-1 items-end gap-x-12 gap-y-5 @5xl/page:grid-cols-[1fr_auto]">
        <Title>{t.title}</Title>
        <div className="grid gap-y-3 text-lg @5xl/page:max-w-md">
          <p className="text-pretty">{t.text}</p>
          <p className="flex flex-wrap gap-x-6 gap-y-1 text-base">
            <Key className="bg-kind-2">{t.wrote}</Key>
            <Key className="bg-kind-3">{t.kit}</Key>
          </p>
        </div>
      </div>
      <ul ref={place} data-grown={grown || undefined} className="group/lines mt-10 grid grid-cols-1 gap-y-8 @5xl/page:mt-14">
        {ROWS.map(({ app, lines, kit }) => (
          <li key={app} className="grid grid-cols-1 gap-x-8 gap-y-2 @3xl/page:grid-cols-[9rem_minmax(0,1fr)]">
            <h3 className="text-lg font-medium">{t.apps[app]}</h3>
            <div className="grid grid-cols-1 gap-y-1.5 tabular-nums">
              {[
                { by: t.wrote, n: lines, color: "bg-kind-2" },
                { by: t.kit, n: kit, color: "bg-kind-3" },
              ].map(({ by, n, color }) => (
                <div key={color} className="flex h-7 items-center gap-3">
                  <span aria-hidden className={cn(BAR, "shrink-0 rounded-e-sm", color)} style={wide(n)} />
                  <span className="whitespace-nowrap">
                    <span className="sr-only">{by}: </span>
                    {t.lines(n)}
                  </span>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Key({ className, children }: { className: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className={cn("size-3 rounded-xs", className)} />
      {children}
    </span>
  )
}
