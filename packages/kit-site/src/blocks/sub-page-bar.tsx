import * as React from "react"
import { CheckCheckIcon, DownloadIcon, PackageIcon } from "lucide-react"

import {
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
  SearchInput,
  Segmented,
  SegmentedItem,
  Switch,
  useKitLocale,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "Sub-page switch with the page’s own controls",
    zh: "带页面操作的子页面切换栏",
  },
  category: "lists",
  height: 600,
  replaces: "PenguinHarness SubPageBar",
} as const

type Page = "installed" | "browse" | "updates"

const copy = {
  en: {
    title: "Plugins",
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
    none: (query: string) => `No plugins match “${query}”`,
    clear: "Clear search",
  },
  zh: {
    title: "插件",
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
    none: (query: string) => `没有插件匹配「${query}」`,
    clear: "清除搜索",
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
      zh: "驱动无头浏览器，截图，并记录 Agent 工作时页面发出的每个网络请求。",
    },
  },
]

const catalog = [
  { name: "Linear", official: true, detail: { en: "Create and update issues from a session.", zh: "在会话里创建和更新 issue。" } },
  { name: "Sentry", official: true, detail: { en: "Pull the stack trace of an error into context.", zh: "把错误的调用栈拉进上下文。" } },
  { name: "Figma", official: false, detail: { en: "Read frames and export assets.", zh: "读取画框并导出资源。" } },
]

type Plugin = { name: string; detail: { en: string; zh: string }; on?: boolean; official?: boolean }

const lists: Record<Page, Plugin[]> = { installed, browse: catalog, updates: [] }

export default function SubPageBarBlock() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const [page, setPage] = React.useState<Page>("installed")
  // One query for all pages: a switch keeps what was typed.
  const [query, setQuery] = React.useState("")
  const search = query.trim()
  const shown = lists[page].filter((p) => `${p.name} ${p.detail[lang]}`.toLowerCase().includes(search.toLowerCase()))

  return (
    <PageFrame>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{t.title}</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button variant="outline">
            <DownloadIcon />
            {t.import}
          </Button>
        </PageHeaderActions>
      </PageHeader>

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={page} onValueChange={(value) => setPage(value as Page)} aria-label={t.switch}>
            {(Object.keys(t.pages) as Page[]).map((p) => (
              <SegmentedItem key={p} value={p}>
                {t.pages[p]}
              </SegmentedItem>
            ))}
          </Segmented>
          {lists[page].length > 0 ? (
            <SearchInput
              value={query}
              onValueChange={setQuery}
              placeholder={t.search[page]}
              aria-label={t.search[page]}
              className="min-w-40 flex-1 sm:ms-auto sm:max-w-56"
            />
          ) : null}
        </div>

        {lists[page].length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CheckCheckIcon />
              </EmptyMedia>
              <EmptyTitle>{t.upToDate}</EmptyTitle>
              <EmptyDescription>{t.upToDateHint}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline">{t.checkNow}</Button>
            </EmptyContent>
          </Empty>
        ) : shown.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t.none(search)}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => setQuery("")}>
                {t.clear}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          // Out by a row's own padding, so that names stand under the title.
          <div className="-mx-3">
            <ItemGroup>
              {shown.map((p, i) => (
                <React.Fragment key={p.name}>
                  {i > 0 ? <ItemSeparator /> : null}
                  <Item>
                    <ItemMedia variant="icon">
                      <PackageIcon />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle>
                        {p.name}
                        {p.official ? <Badge variant="secondary">{t.official}</Badge> : null}
                      </ItemTitle>
                      <ItemDescription>{p.detail[lang]}</ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      {page === "installed" ? (
                        <Switch defaultChecked={p.on} aria-label={t.enable(p.name)} />
                      ) : (
                        <Button variant="outline" size="sm">
                          {t.install}
                        </Button>
                      )}
                    </ItemActions>
                  </Item>
                </React.Fragment>
              ))}
            </ItemGroup>
          </div>
        )}
      </div>
    </PageFrame>
  )
}
