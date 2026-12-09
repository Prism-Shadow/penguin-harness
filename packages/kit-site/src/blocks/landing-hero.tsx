import * as React from "react"
import { ArrowUpRightIcon, TerminalIcon } from "lucide-react"

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CopyButton,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  StatusIcon,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { machineName, machines, sessionAge, sessions, type Lang, type SessionId } from "./demo-data"

export const meta = {
  description: {
    en: "Landing hero with an install command",
    zh: "带安装命令的落地页首屏",
  },
  category: "landing",
  height: 820,
  replaces: "PenguinHarness landing hero; LobeHub awesome Hero",
} as const

const install = "curl -fsSL https://penguin.ooo/install.sh | sh"

const copy = {
  en: {
    badge: "New",
    badgeText: "Approvals from your phone",
    title: "Run your agents where you can see them",
    lead: "Every session on every machine, in one window.",
    primary: "Download for macOS",
    secondary: "Read the docs",
    installLabel: "Install from a terminal",
    copy: "Copy install command",
    card: "Today",
    waiting: "waiting for you",
    changed: "3 files changed",
    allow: "Allow once",
  },
  zh: {
    badge: "新功能",
    badgeText: "在手机上审批",
    // "|" marks a phrase boundary: Chinese display lines break only there (see `phrases`).
    title: "让 Agent|在你看得见的|地方运行",
    lead: "所有机器上的|所有会话，|在一个窗口里。",
    primary: "下载 macOS 版",
    secondary: "阅读文档",
    installLabel: "在终端里安装",
    copy: "复制安装命令",
    card: "今天",
    waiting: "等你处理",
    changed: "改动 3 个文件",
    allow: "仅本次允许",
  },
}

// Today's sessions, from the shared list (demo-data.ts): where each runs, and how long it has run.
const rowIds: SessionId[] = ["migrate", "fixFlaky", "releaseNotes", "bumpVite"]
const iconStatus = { running: "running", waiting: "pending", done: "success", failed: "error" } as const
function rows(lang: Lang) {
  const t = copy[lang]
  return rowIds.map((id) => {
    const s = sessions[id]
    const where = machineName(machines[s.machine], lang)
    const what = s.status === "waiting" ? t.waiting : s.status === "done" ? t.changed : sessionAge(s, lang, true)
    return { status: iconStatus[s.status], title: s.title[lang], meta: `${where} · ${what}` }
  })
}

/**
 * Chinese has no spaces, so a balanced 48px line can split a word ("看/得见"). The copy marks its
 * phrase boundaries with "|"; these become <wbr>, and `break-keep` allows a break nowhere else
 * (`wrap-break-word` still splits a phrase that cannot fit a line on its own).
 */
function phrases(text: string) {
  return text.split("|").map((part, i) => (
    <React.Fragment key={i}>
      {i > 0 ? <wbr /> : null}
      {part}
    </React.Fragment>
  ))
}

export default function LandingHero() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-6xl flex-col items-center gap-12 px-4 pt-16 pb-16 sm:px-8 sm:pt-24 lg:flex-row lg:items-center lg:gap-16 lg:py-24">
      <div className="flex w-full max-w-xl min-w-0 flex-col items-center lg:flex-1 gap-6 text-center lg:items-start lg:text-start">
        <Badge variant="outline" className="h-6 gap-1.5 px-2">
          <span className="font-semibold">{t.badge}</span>
          <span className="text-muted-foreground">{t.badgeText}</span>
        </Badge>
        <h1 className="font-heading text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl sm:tracking-tighter break-keep wrap-break-word">
          {phrases(t.title)}
        </h1>
        <p className="text-foreground text-base text-pretty break-keep wrap-break-word sm:text-lg">{phrases(t.lead)}</p>
        <div className="flex flex-wrap justify-center gap-2 lg:justify-start">
          <Button size="lg">{t.primary}</Button>
          <Button size="lg" variant="outline" render={<a href="#docs" />}>
            {t.secondary}
            <ArrowUpRightIcon data-icon="inline-end" />
          </Button>
        </div>
        <div className="bg-muted/60 flex w-full max-w-md items-center gap-2 rounded-lg border py-1 ps-3 pe-1">
          <TerminalIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <code aria-label={t.installLabel} className="min-w-0 flex-1 truncate text-start font-mono text-xs" title={install}>
            {install}
          </code>
          <CopyButton value={install} aria-label={t.copy} />
        </div>
      </div>

      {/* The picture is the product: kit parts, not a screenshot. */}
      <Card className="w-full max-w-md shadow-md lg:max-w-none lg:min-h-90 lg:flex-1" aria-hidden>
        <CardHeader>
          <CardTitle>{t.card}</CardTitle>
        </CardHeader>
        <CardContent>
          <ItemGroup>
            {rows(lang).map((row, i) => (
              <React.Fragment key={row.title}>
                {i > 0 ? <ItemSeparator /> : null}
                <Item size="sm" className="px-0">
                  {/* Only the row that needs the person takes a color: its hourglass. */}
                  <StatusIcon
                    status={row.status}
                    className={row.status === "pending" ? "self-start mt-0.5" : "text-muted-foreground self-start mt-0.5"}
                  />
                  <ItemContent>
                    <ItemTitle>{row.title}</ItemTitle>
                    <ItemDescription>{row.meta}</ItemDescription>
                  </ItemContent>
                  {row.status === "pending" ? (
                    <ItemActions>
                      <Button size="sm" variant="outline" tabIndex={-1}>
                        {t.allow}
                      </Button>
                    </ItemActions>
                  ) : null}
                </Item>
              </React.Fragment>
            ))}
          </ItemGroup>
        </CardContent>
      </Card>
    </main>
  )
}
