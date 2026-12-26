import * as React from "react"
import { UploadIcon } from "lucide-react"

import {
  AppIcon,
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  PageBar,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
  SearchInput,
  Spinner,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"

export const meta: BlockMeta = {
  description: {
    en: "Catalog with a search, categories and what is installed",
    zh: "带搜索、分类和已安装列表的目录页",
  },
  category: "lists",
  height: 720,
  replaces: "The Web App's Plugins page (library/plugin/src/web/plugins-page.tsx)",
}

type Category = "all" | "develop" | "office" | "improve"
type State = "update" | "installed" | "available"

const copy = {
  en: {
    title: "Plugins",
    import: "Import plugin",
    search: "Search plugins",
    categories: { all: "All", develop: "Development", office: "Office", improve: "Self-improvement" } as Record<Category, string>,
    states: { update: "Updates", installed: "Installed", available: "Available" } as Record<State, string>,
    update: "Update",
    updateOf: (name: string) => `Update ${name}`,
    install: "Install",
    installOf: (name: string) => `Install ${name}`,
    working: "In progress",
    enable: (name: string) => `Turn on ${name}`,
    none: "No matching plugins",
    clear: "Show all plugins",
  },
  zh: {
    title: "插件市场",
    import: "导入插件",
    search: "搜索插件",
    categories: { all: "全部", develop: "软件开发", office: "办公效率", improve: "Agent 自进化" } as Record<Category, string>,
    states: { update: "有更新", installed: "已安装", available: "可以安装" } as Record<State, string>,
    update: "更新",
    updateOf: (name: string) => `更新 ${name}`,
    install: "安装",
    installOf: (name: string) => `安装 ${name}`,
    working: "正在进行",
    enable: (name: string) => `启用 ${name}`,
    none: "没有匹配的插件",
    clear: "显示全部插件",
  },
}

type Plugin = { id: string; category: Category; state: State; name: { en: string; zh: string }; line: { en: string; zh: string } }

const catalog: Plugin[] = [
  {
    id: "software-development",
    category: "develop",
    state: "update",
    name: { en: "Software development", zh: "软件开发" },
    line: { en: "Engineering practice and product-grade web design.", zh: "软件工程实践与产品级网页设计。" },
  },
  {
    id: "browser-automation",
    category: "develop",
    state: "installed",
    name: { en: "Browser automation", zh: "浏览器自动化" },
    line: { en: "Reads pages, takes actions and collects data in a browser.", zh: "在内置浏览器或你的 Chrome 中读取页面、执行操作、提取数据。" },
  },
  {
    id: "goal",
    category: "improve",
    state: "installed",
    name: { en: "Goal", zh: "目标模式" },
    line: { en: "Keeps an agent working until the goal is met.", zh: "让 Agent 一直工作，直到达成目标。" },
  },
  {
    id: "data-analysis",
    category: "office",
    state: "available",
    name: { en: "Data analysis", zh: "数据分析" },
    line: { en: "Cleans tables, draws charts and writes up the findings.", zh: "整理表格、绘制图表并写出结论。" },
  },
  {
    id: "humanizer",
    category: "office",
    state: "available",
    name: { en: "Humanizer", zh: "去 AI 味写作" },
    line: { en: "Rewrites a text so it reads as if a person wrote it.", zh: "把文字改写得像人写的一样。" },
  },
  {
    id: "continual-learning",
    category: "improve",
    state: "available",
    name: { en: "Continual learning", zh: "持续学习" },
    line: { en: "Turns what an agent learned in a chat into a skill.", zh: "把 Agent 在对话里学到的东西存成技能。" },
  },
]

export default function PluginsBlock() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const [category, setCategory] = React.useState<Category>("all")
  const [query, setQuery] = React.useState("")
  const [states, setStates] = React.useState(() => Object.fromEntries(catalog.map((p) => [p.id, p.state])))
  const [working, setWorking] = React.useState<string | null>(null)
  const timer = React.useRef(0)
  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  const q = query.trim().toLowerCase()
  const shown = catalog.filter(
    (p) => (category === "all" || p.category === category) && `${p.name[lang]} ${p.line[lang]}`.toLowerCase().includes(q)
  )

  /** An update or an install: the row's button says that it goes on, then the row moves to Installed. */
  function run(id: string) {
    setWorking(id)
    timer.current = window.setTimeout(() => {
      setStates((all) => ({ ...all, [id]: "installed" }))
      setWorking(null)
    }, 1200)
  }

  return (
    <PageBar className="h-svh">
      <PageFrame contentClassName="max-w-3xl gap-6">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{t.title}</PageHeaderTitle>
          </PageHeaderContent>
          <PageHeaderActions>
            <Button variant="outline" size="sm">
              <UploadIcon />
              {t.import}
            </Button>
          </PageHeaderActions>
        </PageHeader>
        <div className="flex flex-col gap-3">
          <SearchInput value={query} onValueChange={setQuery} placeholder={t.search} aria-label={t.search} />
          <Tabs value={category} onValueChange={(value) => setCategory(value as Category)}>
            <TabsList variant="line" overflow="menu" className="w-full justify-start">
              {(Object.keys(t.categories) as Category[]).map((id) => (
                <TabsTrigger key={id} value={id} className="flex-none">
                  {t.categories[id]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        {shown.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t.none}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("")
                  setCategory("all")
                }}
              >
                {t.clear}
              </Button>
            </EmptyContent>
          </Empty>
        ) : null}
        {(Object.keys(t.states) as State[]).map((state) => {
          const plugins = shown.filter((p) => states[p.id] === state)
          if (plugins.length === 0) return null
          return (
            <InsetGroup key={state}>
              <InsetGroupLabel>{t.states[state]}</InsetGroupLabel>
              <InsetGroupContent>
                {plugins.map((p) => (
                  <Item key={p.id} size="sm">
                    <ItemMedia>
                      <AppIcon plugin={`@penguinharness/${p.id}`} size={32} />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle>{p.name[lang]}</ItemTitle>
                      <ItemDescription>{p.line[lang]}</ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      {state === "installed" ? (
                        <Switch defaultChecked aria-label={t.enable(p.name[lang])} />
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={working !== null}
                          aria-label={(state === "update" ? t.updateOf : t.installOf)(p.name[lang])}
                          onClick={() => run(p.id)}
                        >
                          {working === p.id ? <Spinner aria-label={t.working} /> : null}
                          {state === "update" ? t.update : t.install}
                        </Button>
                      )}
                    </ItemActions>
                  </Item>
                ))}
              </InsetGroupContent>
            </InsetGroup>
          )
        })}
      </PageFrame>
    </PageBar>
  )
}
