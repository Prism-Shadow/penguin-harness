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

export const meta = {
  description: {
    en: "A landing hero: the promise in one line, what it means in two, the two next steps, an install command, and a picture of the product made of the product's own parts.",
    zh: "落地页首屏：一句话说清承诺，两行讲明含义，两个下一步，一条安装命令，再配一张用产品自身组件拼出的产品图。",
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
    lead: "One window for every session on every machine: what each agent is doing, what it changed and what it is waiting for you to approve.",
    primary: "Download for macOS",
    secondary: "Read the docs",
    installLabel: "Install from a terminal",
    copy: "Copy install command",
    card: "Today",
    rows: [
      { status: "running" as const, title: "Migrate settings forms to Field", meta: "build-box-02 · 14 min" },
      { status: "pending" as const, title: "Fix flaky e2e in session list", meta: "MacBook Pro · waiting for you" },
      { status: "success" as const, title: "Draft release notes for 0.3", meta: "MacBook Pro · 3 files changed" },
      { status: "running" as const, title: "Bump Vite and fix the build", meta: "gpu-runner · 3 min" },
    ],
    allow: "Allow once",
  },
  zh: {
    badge: "新功能",
    badgeText: "在手机上审批",
    // "|" marks a phrase boundary: Chinese display lines break only there (see `phrases`).
    title: "让智能体|在你看得见的|地方运行",
    lead: "一个窗口|看清|每台机器上的|每个会话：|每个智能体|在做什么、|改了什么、|在等你|批准什么。",
    primary: "下载 macOS 版",
    secondary: "阅读文档",
    installLabel: "在终端里安装",
    copy: "复制安装命令",
    card: "今天",
    rows: [
      { status: "running" as const, title: "把设置表单迁移到 Field", meta: "build-box-02 · 14 分钟" },
      { status: "pending" as const, title: "修复会话列表里不稳定的端到端测试", meta: "MacBook Pro · 等你处理" },
      { status: "success" as const, title: "起草 0.3 版本说明", meta: "MacBook Pro · 改动 3 个文件" },
      { status: "running" as const, title: "升级 Vite 并修好构建", meta: "gpu-runner · 3 分钟" },
    ],
    allow: "允许一次",
  },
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
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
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
            {t.rows.map((row, i) => (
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
