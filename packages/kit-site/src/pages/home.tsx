import * as React from "react"
import { Link } from "react-router"
import { CopyButton, buttonVariants, cn } from "@prismshadow/penguin-kit"

import { MadeOf, WhenNear } from "../home/shop"
import { FloristApp } from "../home/shops/florist"
import { Yours } from "../home/yours"
import { type Lang, usePrefs } from "../site/prefs"
import { components } from "../site/registry"

const DarkroomApp = React.lazy(() => import("../home/shops/darkroom"))
const MenuApp = React.lazy(() => import("../home/shops/menu"))
const RoastApp = React.lazy(() => import("../home/shops/roast"))
const WallApp = React.lazy(() => import("../home/shops/wall"))

const copy = {
  en: {
    title: ["An app for", "a florist,", "by an Agent."],
    lead: `Penguin Kit is ${components.length} React components for the apps Agents write. This one works: put in a peony.`,
    start: "Get started",
    browse: "Browse components",
    wall: ["One for a climbing gym.", "Color says what a thing is. Here it is the route, on the wall and in the row above it."],
    darkroom: ["One for a darkroom.", "Quiet while the paper lies in its tray. It speaks up when a hand is needed."],
    menu: ["One for a kitchen.", "Each language has a layout of its own. Turn the sheet into Chinese."],
    roast: ["One for a coffee roastery.", "The chart, the slider and the side with the beans say one and the same thing. Take the gas and try to stay on the line."],
  },
  zh: {
    title: ["给花店的", "应用，", "Agent 写的。"],
    lead: `Penguin Kit 是 ${components.length} 个 React 组件，Agent 拿它写应用。这一个就能用，加一枝芍药试试。`,
    start: "开始使用",
    browse: "浏览组件",
    wall: ["给岩馆的。", "颜色说明这是什么。在这里，一种颜色就是一条线，墙上和上面那一排都是。"],
    darkroom: ["给暗房的。", "相纸泡着的时候它不出声，要你动手了才亮起来。"],
    menu: ["给饭馆的。", "中文和英文各有各的排法。把菜单换成 English 看看。"],
    roast: ["给咖啡|烘焙师的。", "图表、滑块和豆子那一侧，说的是同一件事。火力交给你，试着跟上那条线。"],
  },
} satisfies Record<Lang, unknown>

/** A walk past apps that Agents wrote with the kit, each for another trade; the last place is the reader's. */
export function HomePage() {
  const { lang } = usePrefs()
  const t = copy[lang]
  return (
    <div className="@container/page" data-page="home">
      <section data-first className="grid @min-[70rem]/page:h-[calc(100svh-var(--shell-row))] @min-[70rem]/page:max-h-240 @min-[70rem]/page:min-h-168 @min-[70rem]/page:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
        <header className="flex flex-col items-start px-(--site-page-px) pt-10 pb-8 @min-[70rem]/page:pt-14">
          <h1 className="font-heading text-5xl leading-[1.1] font-semibold tracking-tighter @min-[70rem]/page:text-6xl">
            {t.title.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </h1>
          <p className="mt-6 text-lg text-pretty">{t.lead}</p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Link to="/docs" className={buttonVariants({ size: "lg" })}>
              {t.start}
            </Link>
            <Link to="/docs/components" className={buttonVariants({ variant: "ghost", size: "lg" })}>
              {t.browse}
            </Link>
          </div>
          <MadeOf file="florist" className="mt-auto @max-[70rem]/page:hidden" />
        </header>
        <div className="border-t @min-[70rem]/page:min-h-0 @min-[70rem]/page:border-s @min-[70rem]/page:border-t-0">
          <FloristApp />
        </div>
      </section>
      <section className="pt-24 @5xl/page:pt-40">
        <Words title={t.wall[0]} text={t.wall[1]} file="wall" wide className="px-(--site-page-px)" />
        <WhenNear className="mt-10 min-h-160 border-y @5xl/page:mt-14">
          <WallApp />
        </WhenNear>
      </section>
      {/* Two shops side by side, of another size and not on one line. */}
      <div className="grid gap-x-16 gap-y-24 px-(--site-page-px) pt-24 @5xl/page:grid-cols-[23rem_minmax(0,1fr)] @5xl/page:pt-40">
        <section className="flex flex-col gap-10">
          <WhenNear className="h-176 max-w-sm">
            <DarkroomApp />
          </WhenNear>
          <Words title={t.darkroom[0]} text={t.darkroom[1]} file="darkroom" />
        </section>
        <section className="flex flex-col gap-10 @5xl/page:pt-24">
          <Words title={t.menu[0]} text={t.menu[1]} file="menu" wide />
          <WhenNear className="min-h-176 @7xl/page:h-176">
            <MenuApp />
          </WhenNear>
        </section>
      </div>
      {/* The first screen the other way round. */}
      <section className="mt-24 grid border-y @5xl/page:mt-40 @7xl/page:h-184 @5xl/page:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
        <WhenNear className="min-h-160 @5xl/page:min-h-0 @5xl/page:border-e @max-5xl/page:order-2 @max-5xl/page:border-t">
          <RoastApp />
        </WhenNear>
        <Words title={t.roast[0]} text={t.roast[1]} file="roast" className="content-end px-(--site-page-px) py-10" />
      </section>
      <Yours />
    </div>
  )
}

/** A line of display type breaks where a phrase ends ("|"), never inside a word. */
const phrases = (text: string) => text.split("|").map((part, i) => [i ? <wbr key={i} /> : null, part])

/** What is said of one app: for whom, what it shows of the kit, and what it is made of. */
function Words({ title, text, file, wide, className }: { title: string; text: string; file: string; wide?: boolean; className?: string }) {
  return (
    <div className={cn("grid items-end gap-x-12 gap-y-5", wide && "@5xl/page:grid-cols-[1fr_auto]", className)}>
      <h2 className="font-heading text-5xl leading-[1.1] font-semibold tracking-tighter text-balance wrap-break-word break-keep @3xl/page:text-7xl">{phrases(title)}</h2>
      <div className={cn("grid gap-x-12 gap-y-4", wide && "@5xl/page:max-w-md")}>
        <p className="text-lg text-pretty">{text}</p>
        <MadeOf file={file} />
      </div>
    </div>
  )
}
