import * as React from "react"
import { BlocksIcon, CheckCheckIcon, DownloadIcon, PackageIcon, SearchIcon } from "lucide-react"

import {
  Badge,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Segmented,
  SegmentedItem,
  Switch,
  useKitLocale,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "A sub-page bar: the tab's sub-pages as one switch, with the current sub-page's own controls at the row's end, the same in every state of the page.",
    zh: "子页面栏：当前标签下的子页面做成一个切换器，行尾是当前子页面自己的控件；页面无论加载、为空还是有内容，这一行都不变。",
  },
  category: "lists",
  height: 600,
  replaces: "PenguinHarness SubPageBar",
} as const

type Page = "installed" | "browse" | "updates"

const copy = {
  en: {
    title: "Plugins",
    lead: "Tools and skills your agents can use in every session.",
    switch: "Plugin pages",
    pages: { installed: "Installed", browse: "Browse", updates: "Updates" } as Record<Page, string>,
    search: { installed: "Search installed", browse: "Search plugins", updates: "Search updates" } as Record<Page, string>,
    import: "Import",
    install: "Install",
    enable: (name: string) => `Enable ${name}`,
    upToDate: "Everything is up to date",
    upToDateHint: "Plugins update on their own when a session is not using them.",
    checkNow: "Check now",
    official: "Official",
  },
  zh: {
    title: "插件",
    lead: "智能体在每个会话里都能用的工具和技能。",
    switch: "插件页面",
    pages: { installed: "已安装", browse: "浏览", updates: "更新" } as Record<Page, string>,
    search: { installed: "搜索已安装", browse: "搜索插件", updates: "搜索更新" } as Record<Page, string>,
    import: "导入",
    install: "安装",
    enable: (name: string) => `启用 ${name}`,
    upToDate: "都是最新版本",
    upToDateHint: "插件会在没有会话使用时自动更新。",
    checkNow: "立即检查",
    official: "官方",
  },
}

const installed = [
  {
    name: "GitHub",
    on: true,
    detail: { en: "Read issues and pull requests, open reviews.", zh: "读取 issue 和 pull request，发起评审。" },
  },
  {
    name: "Postgres",
    on: true,
    detail: { en: "Query a database read-only through a saved connection.", zh: "通过保存的连接以只读方式查询数据库。" },
  },
  {
    name: "browser-automation-with-screenshots-and-network-capture",
    on: false,
    detail: {
      en: "Drive a headless browser, capture screenshots and record every network request a page makes while the agent works.",
      zh: "驱动无头浏览器，截图，并记录智能体工作时页面发出的每个网络请求。",
    },
  },
]

const catalog = [
  { name: "Linear", official: true, detail: { en: "Create and update issues from a session.", zh: "在会话里创建和更新 issue。" } },
  { name: "Sentry", official: true, detail: { en: "Pull the stack trace of an error into context.", zh: "把错误的调用栈拉进上下文。" } },
  { name: "Figma", official: false, detail: { en: "Read frames and export assets.", zh: "读取画框并导出资源。" } },
]

export default function SubPageBarBlock() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const [page, setPage] = React.useState<Page>("installed")

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-3xl flex-col gap-6 p-4 sm:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-xl font-semibold tracking-tight">{t.title}</h1>
        <p className="text-muted-foreground text-sm">{t.lead}</p>
      </header>

      {/* The bar: the switch spans the row on a phone and holds a fixed width from sm up, so its
          labels never move; the controls wrap under it on a narrow screen. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented value={page} onValueChange={(v) => setPage(v as Page)} aria-label={t.switch} className="w-full sm:w-80">
          {(Object.keys(t.pages) as Page[]).map((p) => (
            <SegmentedItem key={p} value={p}>
              {t.pages[p]}
            </SegmentedItem>
          ))}
        </Segmented>
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <InputGroup className="min-w-0 flex-1 sm:w-56 sm:flex-none">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput placeholder={t.search[page]} aria-label={t.search[page]} />
          </InputGroup>
          <Button variant="outline">
            <DownloadIcon />
            {t.import}
          </Button>
        </div>
      </div>

      {page === "installed" ? (
        <ItemGroup className="rounded-xl border">
          {installed.map((p, i) => (
            <React.Fragment key={p.name}>
              {i > 0 ? <ItemSeparator /> : null}
              <Item>
                <ItemMedia variant="icon">
                  <PackageIcon />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{p.name}</ItemTitle>
                  <ItemDescription>{p.detail[lang]}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Switch defaultChecked={p.on} aria-label={t.enable(p.name)} />
                </ItemActions>
              </Item>
            </React.Fragment>
          ))}
        </ItemGroup>
      ) : page === "browse" ? (
        <ItemGroup className="rounded-xl border">
          {catalog.map((p, i) => (
            <React.Fragment key={p.name}>
              {i > 0 ? <ItemSeparator /> : null}
              <Item>
                <ItemMedia variant="icon">
                  <BlocksIcon />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>
                    {p.name}
                    {p.official ? <Badge variant="secondary">{t.official}</Badge> : null}
                  </ItemTitle>
                  <ItemDescription>{p.detail[lang]}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button variant="outline" size="sm">
                    {t.install}
                  </Button>
                </ItemActions>
              </Item>
            </React.Fragment>
          ))}
        </ItemGroup>
      ) : (
        <Empty className="flex-none border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CheckCheckIcon />
            </EmptyMedia>
            <EmptyTitle>{t.upToDate}</EmptyTitle>
            <EmptyDescription>{t.upToDateHint}</EmptyDescription>
          </EmptyHeader>
          <Button variant="outline" size="sm">
            {t.checkNow}
          </Button>
        </Empty>
      )}
    </main>
  )
}
