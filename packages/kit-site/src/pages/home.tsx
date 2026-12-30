import { Link } from "react-router"
import { buttonVariants } from "@prismshadow/penguin-kit"

import FloristApp from "../home/apps/florist/app"
import { AlreadyWritten } from "../home/already-written"
import { AppPlace } from "../home/app-place"
import { MadeOf } from "../home/made-of"
import { WithoutSaying } from "../home/without-saying"
import { Asked, Words } from "../home/words"
import { Yours } from "../home/yours"
import { type Lang, usePrefs } from "../site/prefs"
import { components } from "../site/registry"
import { DOWNLOAD } from "../site/repository"

const darkroom = () => import("../home/apps/darkroom/app")
const lease = () => import("../home/apps/lease/app")
const menu = () => import("../home/apps/menu/app")
const wall = () => import("../home/apps/wall/app")

const copy = {
  en: {
    title: ["An app for", "a florist,", "by an Agent."],
    saves: "Penguin Kit saves tokens.",
    lead: `The component library of PenguinHarness: ${components.length} React parts are there already. The Agent writes only what is the shop’s own.`,
    start: "Download PenguinHarness",
    browse: "Browse components",
    lease: "“Make me a page for this: I’m about to sign a lease. The Agent goes through it clause by clause, rewrites what is bad for me, and asks before it writes to the landlord.”",
    wall: "One for a climbing gym.",
    darkroom: ["One for a darkroom.", "Quiet while the paper lies in its tray. It speaks up when a hand is needed."],
    menu: ["One for a kitchen.", "Turn the sheet into Chinese."],
  },
  zh: {
    title: ["给花店的", "应用，", "Agent 写的。"],
    saves: "Penguin Kit 让 Agent 省 token。",
    lead: `它是 PenguinHarness 的组件库，${components.length} 个 React 组件都是现成的，Agent 只写这家店自己的东西。`,
    start: "下载 PenguinHarness",
    browse: "浏览组件",
    lease: "「搓一个页面：我要签租房合同，Agent 一条一条看，对我不利的改好，发给房东之前先问我。」",
    wall: "给岩馆的。",
    darkroom: ["给暗房的。", "相纸泡着的时候它不出声，要你动手了才亮起来。"],
    menu: ["给饭馆的。", "把菜单换成 English 看看。"],
  },
} satisfies Record<Lang, unknown>

/** A walk past apps that Agents wrote with the kit, each for another trade; the last place is the reader's. */
export function HomePage() {
  const { lang } = usePrefs()
  const t = copy[lang]
  return (
    <div className="@container/page" data-page="home">
      {/* The first screen is the window's height, a low one too: the bunch, the sum and both buttons are in it. */}
      <section data-first className="grid grid-cols-1 @6xl/page:h-[calc(100svh-var(--shell-row))] @6xl/page:max-h-240 @6xl/page:min-h-128 @6xl/page:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] @6xl/page:grid-rows-[minmax(0,1fr)]">
        <header className="flex flex-col items-start px-(--site-page-px) pt-10 pb-8 @6xl/page:pt-7 @6xl/page:pb-4">
          <h1 className="font-heading text-5xl leading-[1.1] font-semibold tracking-tighter @max-xs/page:text-4xl @6xl/page:text-6xl">
            {t.title.map((line) => (
              <span key={line} className="block whitespace-nowrap">
                {line}
              </span>
            ))}
          </h1>
          <p className="mt-4 font-heading text-2xl font-semibold tracking-tight">{t.saves}</p>
          <p className="mt-2 max-w-2xl text-lg text-pretty">{t.lead}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <a href={DOWNLOAD} className={buttonVariants({ size: "lg" })}>
              {t.start}
            </a>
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
      <section className="pt-24 @5xl/page:pt-40" data-app="lease">
        <Asked say={t.lease} app="lease" className="px-(--site-page-px)" />
        <AppPlace load={lease} headingLevel={2} className="mt-10 border-y @5xl/page:mt-14 @5xl/page:h-[calc(100svh-var(--shell-row))] @5xl/page:max-h-240 @5xl/page:min-h-160" />
      </section>
      <AlreadyWritten />
      <section className="pt-24 @5xl/page:pt-40">
        <Words title={t.wall} app="wall" wide className="px-(--site-page-px)" />
        <AppPlace load={wall} headingLevel={3} className="mt-10 min-h-160 border-y @5xl/page:mt-14" />
      </section>
      {/* Two shops side by side, of another size and not on one line. */}
      <div className="grid grid-cols-1 gap-x-16 gap-y-24 px-(--site-page-px) pt-24 @5xl/page:grid-cols-[23rem_minmax(0,1fr)] @5xl/page:pt-40">
        <section className="flex min-w-0 flex-col gap-10">
          <AppPlace load={darkroom} headingLevel={2} className="h-176 max-w-sm" />
          <Words title={t.darkroom[0]} text={t.darkroom[1]} app="darkroom" />
        </section>
        <section className="flex min-w-0 flex-col gap-10 @5xl/page:pt-24">
          <Words title={t.menu[0]} text={t.menu[1]} app="menu" wide />
          <AppPlace load={menu} headingLevel={3} className="min-h-176 @7xl/page:h-176" />
        </section>
      </div>
      <WithoutSaying />
      <Yours />
    </div>
  )
}
