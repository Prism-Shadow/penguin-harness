import * as React from "react"
import { cn } from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "../site/prefs"
import { type AppName, linesOf } from "./app-lines"
import { useInSight } from "./app-place"
import { Title } from "./words"

/** In the order of the page. */
const APPS: AppName[] = ["florist", "wall", "darkroom", "menu", "roast"]
const ROWS = APPS.map((app) => ({ app, ...linesOf(app) }))
/** The longest bar leaves room for its number. */
const TOP = Math.max(...ROWS.map((row) => row.kit))

const copy = {
  en: {
    title: "Saves tokens: |most of it is |already written.",
    text: "Every line an Agent writes takes tokens. What the kit has, it only has to import.",
    wrote: "Written by the Agent",
    drawing: "Drawn by the Agent",
    kit: "Already there, in the kit",
    apps: { florist: "Florist", wall: "Climbing gym", darkroom: "Darkroom", menu: "Kitchen", roast: "Coffee roastery" },
    lines: (n: number, drawing: number) => `${n} lines${drawing ? `, and ${drawing} of drawing` : ""}`,
    ready: (n: number) => `${n.toLocaleString("en")} lines`,
    css: "15 apps, and not one line of CSS written.",
    how: "The 15 apps are others than these five: DeepSeek Flash built them with Penguin Kit on December 27 to 29, 2026. For the kit we count the TypeScript files behind the parts an app imports, each file once, without comments and empty lines.",
  },
  zh: {
    title: "省 token，|省在不用写。",
    text: "Agent 每写一行都要花 token。组件库里有的，它导入就能用。",
    wrote: "Agent 写的",
    drawing: "Agent 画的图",
    kit: "现成的，不用写",
    apps: { florist: "花店", wall: "岩馆", darkroom: "暗房", menu: "饭馆", roast: "咖啡烘焙" },
    lines: (n: number, drawing: number) => `${n} 行${drawing ? `，另有 ${drawing} 行画图` : ""}`,
    ready: (n: number) => `${n.toLocaleString("en")} 行`,
    css: "15 个应用，一行 CSS 都没写。",
    how: "这 15 个应用不是上面五个，是 DeepSeek Flash 在 2026 年 12 月 27 日至 29 日用 Penguin Kit 做的。组件库的行数，数的是应用导入的部件背后的 TypeScript 文件，每个文件只算一次，注释和空行不算。",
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
            <Key className="bg-kind-2/45">{t.drawing}</Key>
            <Key className="bg-kind-3">{t.kit}</Key>
          </p>
        </div>
      </div>
      <ul ref={place} data-grown={grown || undefined} className="group/lines mt-10 grid grid-cols-1 gap-y-8 @5xl/page:mt-14">
        {ROWS.map(({ app, lines, drawing, kit }) => (
          <li key={app} className="grid grid-cols-1 gap-x-8 gap-y-2 @3xl/page:grid-cols-[9rem_minmax(0,1fr)]">
            <h3 className="text-lg font-medium">{t.apps[app]}</h3>
            <div className="grid grid-cols-1 gap-y-1.5 tabular-nums">
              <div className="flex h-7 items-center gap-3">
                <span aria-hidden className={cn(BAR, "flex shrink-0 overflow-hidden rounded-e-sm")} style={wide(lines + drawing)}>
                  <span className="h-full bg-kind-2" style={{ flexGrow: lines }} />
                  <span className="h-full bg-kind-2/45" style={{ flexGrow: drawing }} />
                </span>
                <span className="min-w-0">
                  <span className="sr-only">{t.wrote}: </span>
                  {t.lines(lines, drawing)}
                </span>
              </div>
              <div className="flex h-7 items-center gap-3">
                {/* ui-allow hand-box: a bar of the picture, as long as its lines */}
                <span aria-hidden className={cn(BAR, "shrink-0 rounded-e-sm bg-kind-3")} style={wide(kit)} />
                <span className="whitespace-nowrap">
                  <span className="sr-only">{t.kit}: </span>
                  {t.ready(kit)}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-12 text-2xl font-medium tracking-tight text-pretty @5xl/page:text-3xl">{t.css}</p>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-pretty text-muted-foreground">{t.how}</p>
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
