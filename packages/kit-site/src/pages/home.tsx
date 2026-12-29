import * as React from "react"
import { Link } from "react-router"
import { CopyButton, buttonVariants } from "@prismshadow/penguin-kit"

import { Principles } from "../home/principles"
import { Stage } from "../home/stage"
import { UsageScreen } from "../home/usage-screen"
import { type Lang, usePrefs } from "../site/prefs"
import { components } from "../site/registry"

const copy = {
  en: {
    title: ["The interface kit", "for agent tools"],
    lead: `PenguinHarness draws its own app with it: chats, tool calls, approvals, diffs, settings. ${components.length} React components in English and Chinese, with the API of shadcn/ui’s Base UI version wherever it has the component too.`,
    start: "Get started",
    browse: "Browse components",
    tell: "Tell your coding agent",
    line: ["Read ", " and build this page with Penguin Kit."],
    copyLine: "Copy this line",
    npm: "Not on npm yet.",
    install: "Install it from the repository",
    screen: "This screen works. Try it.",
    screenLead: "Press a day in the chart, pick an Agent, move the limit, search. Every part follows the others.",
    rules: "Three of its rules",
  },
  zh: {
    title: ["Agent 工具的", "界面组件库"],
    lead: `PenguinHarness 用它画自己的应用：对话、工具调用、审批、Diff、设置。${components.length} 个 React 组件，中英文都支持；shadcn/ui 也有的组件，API 与它的 Base UI 版相同。`,
    start: "开始使用",
    browse: "浏览组件",
    tell: "对你的编程 Agent 说",
    line: ["读一下 ", "，用 Penguin Kit 写这个页面。"],
    copyLine: "复制这句话",
    npm: "还没有发布到 npm，",
    install: "从仓库安装",
    screen: "这一屏是能用的，点点看",
    screenLead: "点图里的一天、选一个 Agent、拖动上限、搜索，每一处都会跟着变。",
    rules: "三条设计原则",
  },
} satisfies Record<Lang, unknown>

/** The kit at work, inside the app's own window: scenes that play, a screen that works, three rules. */
export function HomePage() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const origin = new URL(import.meta.env.BASE_URL, location.origin).href
  const skill = `${origin}skills.md`
  return (
    <div className="px-(--site-page-px)" data-page="home">
      {/* Laid out by the room beside the sidebar, not by the window. */}
      <div className="@container/page mx-auto flex w-full max-w-[76rem] flex-col">
        <header className="pt-10 pb-10 @2xl/page:pt-14 @2xl/page:pb-11">
          <h1 className="font-heading text-4xl leading-[1.08] font-semibold tracking-tighter @xs/page:text-5xl @2xl/page:text-6xl @3xl/page:text-7xl @3xl/page:leading-[1.05]">
            <span className="block">{t.title[0]}</span>
            <span className="block">{t.title[1]}</span>
          </h1>
          <p className="mt-5 max-w-2xl text-base text-pretty @2xl/page:text-lg">{t.lead}</p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Link to="/docs" className={buttonVariants({ size: "lg" })}>
              {t.start}
            </Link>
            <Link to="/docs/components" className={buttonVariants({ variant: "ghost", size: "lg" })}>
              {t.browse}
            </Link>
          </div>
        </header>
        <Stage />
        <Part title={t.screen} lead={t.screenLead}>
          <UsageScreen />
        </Part>
        <Part title={t.rules}>
          <Principles />
        </Part>
        <section className="flex flex-col items-start gap-4 pt-24 pb-6 @2xl/page:pt-36">
          <h2 className="text-muted-foreground">{t.tell}</h2>
          <p className="font-heading max-w-4xl text-xl leading-snug font-medium @2xl/page:text-4xl @2xl/page:leading-snug">
            {t.line[0]}
            <span className="wrap-anywhere">
              {origin}
              <wbr />
              skills.md
            </span>
            {t.line[1]}
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <CopyButton value={t.line.join(skill)} variant="outline">
              {t.copyLine}
            </CopyButton>
            <p className="text-sm text-muted-foreground">
              {t.npm}
              {lang === "en" ? " " : null}
              <Link to="/docs/installation" className="kit-link">
                {t.install}
              </Link>
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}

function Part({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="pt-24 @2xl/page:pt-36">
      <h2 id={id} className="font-heading text-3xl leading-tight font-semibold tracking-tight text-balance @2xl/page:text-5xl @2xl/page:tracking-tighter">
        {title}
      </h2>
      {lead ? <p className="mt-3 max-w-2xl text-base text-pretty text-muted-foreground @2xl/page:text-lg">{lead}</p> : null}
      <div className="mt-10 @2xl/page:mt-14">{children}</div>
    </section>
  )
}
