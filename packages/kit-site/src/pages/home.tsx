import * as React from "react"
import { Link } from "react-router"
import { buttonVariants } from "@prismshadow/penguin-kit"

import FloristApp from "../home/apps/florist/app"
import { Playing, WhenNear } from "../home/in-sight"
import { MadeOf } from "../home/made-of"
import { SameTokens } from "../home/same-tokens"
import { WithoutSaying } from "../home/without-saying"
import { Words } from "../home/words"
import { Yours } from "../home/yours"
import { type Lang, usePrefs } from "../site/prefs"
import { components } from "../site/registry"

const DarkroomApp = React.lazy(() => import("../home/apps/darkroom/app"))
const MenuApp = React.lazy(() => import("../home/apps/menu/app"))
const WallApp = React.lazy(() => import("../home/apps/wall/app"))

const copy = {
  en: {
    title: ["An app for", "a florist,", "by an Agent."],
    lead: `${components.length} React components for Agents to build with. Buttons, forms and charts are there, so the Agent writes only what is the shop’s own. That saves tokens.`,
    start: "Get started",
    browse: "Browse components",
    wall: ["One for a climbing gym.", "Color says what a thing is. Here it is the route, on the wall and in the row above it."],
    darkroom: ["One for a darkroom.", "Quiet while the paper lies in its tray. It speaks up when a hand is needed."],
    menu: ["One for a kitchen.", "Each language has a layout of its own. Turn the sheet into Chinese."],
  },
  zh: {
    title: ["给花店的", "应用，", "Agent 写的。"],
    lead: `Penguin Kit 是给 Agent 用的 ${components.length} 个 React 组件。按钮、表单、图表都是现成的，Agent 只写这家店自己的东西，省 token。`,
    start: "开始使用",
    browse: "浏览组件",
    wall: ["给岩馆的。", "颜色说明这是什么。在这里，一种颜色就是一条线，墙上和上面那一排都是。"],
    darkroom: ["给暗房的。", "相纸泡着的时候它不出声，要你动手了才亮起来。"],
    menu: ["给饭馆的。", "中文和英文各有各的排法。把菜单换成 English 看看。"],
  },
} satisfies Record<Lang, unknown>

/** A walk past apps that Agents wrote with the kit, each for another trade; the last place is the reader's. */
export function HomePage() {
  const { lang } = usePrefs()
  const t = copy[lang]
  return (
    <div className="@container/page" data-page="home">
      {/* The first screen is the window's height, a low one too: the bunch, the sum and both buttons are in it. */}
      <section data-first className="grid @6xl/page:h-[calc(100svh-var(--shell-row))] @6xl/page:max-h-240 @6xl/page:min-h-128 @6xl/page:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] @6xl/page:grid-rows-[minmax(0,1fr)]">
        <header className="flex flex-col items-start px-(--site-page-px) pt-10 pb-8 @6xl/page:pt-7 @6xl/page:pb-4">
          <h1 className="font-heading text-5xl leading-[1.1] font-semibold tracking-tighter @6xl/page:text-6xl">
            {t.title.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-pretty">{t.lead}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Link to="/docs" className={buttonVariants({ size: "lg" })}>
              {t.start}
            </Link>
            <Link to="/docs/components" className={buttonVariants({ variant: "ghost", size: "lg" })}>
              {t.browse}
            </Link>
          </div>
          <MadeOf app="florist" className="mt-auto pt-3 max-sm:pt-6" />
        </header>
        <div className="border-t [contain-intrinsic-height:auto_80rem] [content-visibility:auto] @6xl/page:min-h-0 @6xl/page:border-s @6xl/page:border-t-0">
          <FloristApp headingLevel={2} />
        </div>
      </section>
      <SameTokens />
      <section className="pt-24 @5xl/page:pt-40">
        <Words title={t.wall[0]} text={t.wall[1]} app="wall" wide className="px-(--site-page-px)" />
        <Playing className="mt-10 min-h-160 border-y @5xl/page:mt-14">{(playing) => <WallApp playing={playing} headingLevel={3} />}</Playing>
      </section>
      {/* Two shops side by side, of another size and not on one line. */}
      <div className="grid gap-x-16 gap-y-24 px-(--site-page-px) pt-24 @5xl/page:grid-cols-[23rem_minmax(0,1fr)] @5xl/page:pt-40">
        <section className="flex flex-col gap-10">
          <Playing className="h-176 max-w-sm">{(playing) => <DarkroomApp playing={playing} headingLevel={2} />}</Playing>
          <Words title={t.darkroom[0]} text={t.darkroom[1]} app="darkroom" />
        </section>
        <section className="flex flex-col gap-10 @5xl/page:pt-24">
          <Words title={t.menu[0]} text={t.menu[1]} app="menu" wide />
          <WhenNear className="min-h-176 @7xl/page:h-176">
            <MenuApp headingLevel={3} />
          </WhenNear>
        </section>
      </div>
      <WithoutSaying />
      <Yours />
    </div>
  )
}
