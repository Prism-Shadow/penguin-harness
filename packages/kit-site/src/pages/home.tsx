import * as React from "react"
import { Link } from "react-router"
import { buttonVariants } from "@prismshadow/penguin-kit"

import { AlreadyWritten } from "../home/already-written"
import { AppPlace } from "../home/app-place"
import { ALARM_PLACE } from "../home/apps/alarm/place"
import { WithoutSaying } from "../home/without-saying"
import { Asked, Words } from "../home/words"
import { Yours } from "../home/yours"
import { fetchEarly } from "../site/ask-again"
import { type Lang, usePrefs } from "../site/prefs"
import { components } from "../site/registry"
import { DOWNLOAD } from "../site/repository"

const alarm = () => import("../home/apps/alarm/app")
// Before the page is drawn: once its words are there, some thirty font files stand in the line.
fetchEarly("%files-of src/home/apps/alarm/app.tsx%")
const florist = () => import("../home/apps/florist/app")
const lease = () => import("../home/apps/lease/app")
const returns = () => import("../home/apps/returns/app")
const wall = () => import("../home/apps/wall/app")

const copy = {
  en: {
    title: ["One sentence,", "one page for", "an Agent."],
    alarm: "Build me a page: the site breaks at night, the Agent finds the cause, and asks me before it rolls back.",
    saves: "Penguin Kit saves tokens.",
    lead: `${components.length} React parts, made for PenguinHarness.`,
    start: "Download PenguinHarness",
    browse: "Browse components",
    florist: "An app for a florist.",
    lease: "Build me a page: I’m about to sign a lease. The Agent goes through it clause by clause, rewrites what is bad for me, and asks before it writes to the landlord.",
    wall: "One for a climbing gym.",
    returns: "Build me a page: returns went up. Three helpers look into it at once, and every claim shows its source.",
  },
  zh: {
    title: ["说一句话，", "搓一个 Agent", "页面。"],
    alarm: "搓一个页面：线上报警了，Agent 查日志、找原因，回滚之前先问我。",
    saves: "Penguin Kit 让 Agent 省 token。",
    lead: `PenguinHarness 的组件库，${components.length} 个组件。`,
    start: "下载 PenguinHarness",
    browse: "浏览组件",
    florist: "给花店的应用。",
    lease: "搓一个页面：我要签租房合同，Agent 一条一条看，对我不利的改好，发给房东之前先问我。",
    wall: "给岩馆的。",
    returns: "搓一个页面：退货多了，派三个帮手去查，每句话都有出处。",
  },
} satisfies Record<Lang, unknown>

/** A page for an Agent has the window's height, so that its talk, its answer and its buttons are in sight together. */
const WHOLE = "h-[calc(100svh-var(--shell-row))] max-h-240 min-h-128"

/** One thing an Agent built: what was asked for, and the app under it from edge to edge. */
function Built({ app, load, room, children }: { app: string; load: React.ComponentProps<typeof AppPlace>["load"]; room: string; children: React.ReactNode }) {
  return (
    <section className="pt-24 @5xl/page:pt-40" data-app={app}>
      {children}
      <AppPlace load={load} headingLevel={3} room={room} className="mt-10 border-y @5xl/page:mt-14" />
    </section>
  )
}

/** A walk past what Agents built with the kit: pages for an Agent at one task, and apps for a trade by turns; the last place is the reader's. */
export function HomePage() {
  const { lang } = usePrefs()
  const t = copy[lang]
  return (
    <div className="@container/page" data-page="home">
      {/* The first screen is the window's height, a low one too: the sentence, the page it made and both buttons are in it. */}
      <section data-first className="grid grid-cols-1 @6xl/page:h-[calc(100svh-var(--shell-row))] @6xl/page:max-h-240 @6xl/page:min-h-128 @6xl/page:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] @6xl/page:grid-rows-[minmax(0,1fr)] [@media(height>=50rem)]:@6xl/page:grid-cols-[minmax(0,32rem)_minmax(0,1fr)]">
        <header className="flex flex-col items-start gap-y-4 [@media(height>=50rem)]:@6xl/page:gap-y-6 px-(--site-page-px) pt-10 pb-8 @6xl/page:pt-7 @6xl/page:pb-6">
          <h1 className="font-heading text-5xl leading-[1.1] font-semibold tracking-tighter @max-xs/page:text-4xl @6xl/page:text-6xl [@media(height>=50rem)]:@6xl/page:text-7xl [@media(height>=50rem)]:@6xl/page:leading-[1.1]">
            {t.title.map((line) => (
              <span key={line} className="block whitespace-nowrap">
                {line}
              </span>
            ))}
          </h1>
          <Asked app="alarm" first>
            {t.alarm}
          </Asked>
          <div className="mt-auto max-sm:pt-4">
            <p className="font-heading text-2xl font-semibold tracking-tight [@media(height>=50rem)]:@6xl/page:text-3xl">{t.saves}</p>
            <p className="mt-1 max-w-2xl text-lg text-pretty">{t.lead}</p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <a href={DOWNLOAD} className={buttonVariants({ size: "lg" })}>
                {t.start}
              </a>
              <Link to="/docs/components" className={buttonVariants({ variant: "ghost", size: "lg" })}>
                {t.browse}
              </Link>
            </div>
          </div>
        </header>
        <AppPlace load={alarm} headingLevel={2} waiting={ALARM_PLACE} room={`${WHOLE} @6xl/page:h-auto @6xl/page:min-h-0`} className="border-t @6xl/page:border-s @6xl/page:border-t-0" />
      </section>
      <Built app="florist" load={florist} room="h-291 @2xl/page:h-186">
        <Words title={t.florist} app="florist" wide className="px-(--site-page-px)" />
      </Built>
      <Built app="lease" load={lease} room="h-196 @4xl/page:h-[calc(100svh-var(--shell-row))] @4xl/page:max-h-240 @4xl/page:min-h-128">
        <Asked app="lease" className="px-(--site-page-px)">
          {t.lease}
        </Asked>
      </Built>
      <AlreadyWritten />
      <Built app="wall" load={wall} room="h-182 @4xl/page:h-[calc(100cqw*690/1400+12.2rem)]">
        <Words title={t.wall} app="wall" wide className="px-(--site-page-px)" />
      </Built>
      <Built app="returns" load={returns} room={WHOLE}>
        <Asked app="returns" className="px-(--site-page-px)">
          {t.returns}
        </Asked>
      </Built>
      <WithoutSaying />
      <Yours />
    </div>
  )
}
