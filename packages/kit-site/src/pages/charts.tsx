import * as React from "react"
import { Link, NavLink, useParams } from "react-router"
import {
  ActivityIcon,
  AreaChartIcon,
  ChartScatterIcon,
  BarChart3Icon,
  CheckIcon,
  CopyIcon,
  LineChartIcon,
  MessageSquareTextIcon,
  PieChartIcon,
  RadarIcon,
  type LucideIcon,
} from "lucide-react"
import {
  Button,
  cn,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  buttonVariants,
} from "@prismshadow/penguin-kit"

import { NotFound } from "../site/not-found"
import { PageHero } from "../site/page-hero"
import { CodeView } from "../site/code"
import { usePrefs, type Lang } from "../site/prefs"

/**
 * The chart gallery, copied from ui.shadcn.com/charts: a hero, one tab per chart type
 * (`/charts/<type>`), the type's interactive chart across the page, then a grid of variants. Each
 * variant is one self-contained file under src/charts (`<type>-<variant>.tsx`) exporting the chart
 * as its default, a `title` and a `description`; the grid reads them by globbing, so a new file
 * appears with no registration. Like the component demos, a chart speaks the site language: the
 * `?zh` import is the same file with its copy swapped for the Chinese in src/examples/zh.json.
 */

interface ChartModule {
  default: React.ComponentType
  title?: string
  description?: string
}

const modules = import.meta.glob<ChartModule>("../charts/*.tsx", { eager: true })
const modulesZh = import.meta.glob<ChartModule>("../charts/*.tsx", { eager: true, query: "?zh" })
const sources = import.meta.glob<string>("../charts/*.tsx", { eager: true, query: "?raw", import: "default" })

const isPlain = (n: string) => /-(default|simple)$/.test(n)
const name = (p: string) => p.replace(/^.*\//, "").replace(/\.tsx$/, "")

const charts = Object.entries(modules)
  .map(([p, m]) => ({
    name: name(p),
    Comp: { en: m.default, zh: modulesZh[p]?.default ?? m.default } satisfies Record<Lang, React.ComponentType>,
    title: m.title ?? name(p),
    source: sources[p] ?? "",
  }))
  // The plain chart of each type leads its grid, as on ui.shadcn.com; the variants follow by name.
  .sort((a, b) => Number(isPlain(b.name)) - Number(isPlain(a.name)) || a.name.localeCompare(b.name))

const TYPES: { id: string; icon: LucideIcon; label: Record<Lang, string>; one: Record<Lang, string> }[] = [
  { id: "area", icon: AreaChartIcon, label: { en: "Area charts", zh: "面积图" }, one: { en: "Area chart", zh: "面积图" } },
  { id: "bar", icon: BarChart3Icon, label: { en: "Bar charts", zh: "柱状图" }, one: { en: "Bar chart", zh: "柱状图" } },
  { id: "line", icon: LineChartIcon, label: { en: "Line charts", zh: "折线图" }, one: { en: "Line chart", zh: "折线图" } },
  { id: "pie", icon: PieChartIcon, label: { en: "Pie charts", zh: "饼图" }, one: { en: "Pie chart", zh: "饼图" } },
  { id: "radar", icon: RadarIcon, label: { en: "Radar charts", zh: "雷达图" }, one: { en: "Radar chart", zh: "雷达图" } },
  { id: "radial", icon: PieChartIcon, label: { en: "Radial charts", zh: "径向图" }, one: { en: "Radial chart", zh: "径向图" } },
  { id: "scatter", icon: ChartScatterIcon, label: { en: "Scatter charts", zh: "散点图" }, one: { en: "Scatter chart", zh: "散点图" } },
  { id: "sparkline", icon: ActivityIcon, label: { en: "Sparklines", zh: "迷你图" }, one: { en: "Sparkline", zh: "迷你图" } },
  { id: "tooltip", icon: MessageSquareTextIcon, label: { en: "Tooltips", zh: "提示框" }, one: { en: "Tooltip", zh: "提示框" } },
]

const STRINGS = {
  en: {
    title: "Charts for agent dashboards",
    lead: "Built on Recharts, in the kit's chart colors.",
    browse: "Browse charts",
    docs: "Documentation",
    types: "Chart types",
    copy: "Copy code",
    copied: "Copied",
    viewCode: "View code",
  },
  zh: {
    title: "为 Agent 仪表盘准备的图表",
    lead: "基于 Recharts，使用组件库的图表配色。",
    browse: "浏览图表",
    docs: "文档",
    types: "图表类型",
    copy: "复制代码",
    copied: "已复制",
    viewCode: "查看代码",
  },
} satisfies Record<Lang, Record<string, string>>

export function ChartsPage() {
  const { lang } = usePrefs()
  const t = STRINGS[lang]
  const { type: param } = useParams()
  const found = TYPES.find((x) => x.id === param)
  const type = found ?? TYPES[0]
  const ofType = charts.filter((c) => c.name.startsWith(`${type.id}-`))
  const hero = ofType.find((c) => c.name.endsWith("-interactive"))
  const rest = ofType.filter((c) => c !== hero)
  if (param && !found) return <NotFound />

  return (
    <div className="flex flex-1 flex-col" data-page="charts">
      <PageHero
        title={t.title}
        lead={t.lead}
        actions={
          <>
          <Button size="lg"
            onClick={() => document.getElementById("charts")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            {t.browse}
          </Button>
          <Link to="/docs/components/chart" className={buttonVariants({ variant: "secondary", size: "lg" })}>
            {t.docs}
          </Link>
          </>
        }
      />
      <section id="charts" className="mx-auto w-full max-w-[1400px] scroll-mt-16 px-4 pb-20 md:px-6">
        <nav aria-label={t.types} className="scroll-fade-x -mx-1 mb-6 flex gap-1 overflow-x-auto px-1 pb-1">
          {TYPES.map((x) => (
            <NavLink
              key={x.id}
              to={`/charts/${x.id}`}
              className={cn(
                "shrink-0 rounded-md px-2.5 py-1.5 text-base font-medium whitespace-nowrap transition-colors",
                x.id === type.id ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
              aria-current={x.id === type.id ? "page" : undefined}
            >
              {x.label[lang]}
            </NavLink>
          ))}
        </nav>
        <div className="flex flex-col gap-10">
          {hero ? <ChartCell chart={hero} type={type} /> : null}
          <div className="grid gap-x-6 gap-y-10 md:grid-cols-2 xl:grid-cols-3">
            {rest.map((c) => (
              <ChartCell key={c.name} chart={c} type={type} />
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}

function ChartCell({ chart, type }: { chart: (typeof charts)[number]; type: (typeof TYPES)[number] }) {
  const { lang } = usePrefs()
  const t = STRINGS[lang]
  const [copied, setCopied] = React.useState(false)
  const Icon = type.icon
  const Comp = chart.Comp[lang]
  const copy = async () => {
    await navigator.clipboard.writeText(chart.source)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="flex min-w-0 flex-col gap-2" data-chart={chart.name}>
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-sm">
          <Icon className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{type.one[lang]}</span>
        </span>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={copied ? t.copied : t.copy} onClick={copy} />
            }
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </TooltipTrigger>
          <TooltipContent>{copied ? t.copied : t.copy}</TooltipContent>
        </Tooltip>
        <Sheet>
          <SheetTrigger render={<Button variant="outline" size="sm" />}>{t.viewCode}</SheetTrigger>
          <SheetContent side="right" className="w-full gap-0 sm:max-w-2xl">
            <SheetHeader>
              <SheetTitle lang="en">{chart.title}</SheetTitle>
              <SheetDescription className="font-mono text-xs">src/charts/{chart.name}.tsx</SheetDescription>
            </SheetHeader>
            <div lang="en" className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              <CodeView code={chart.source} className="[&_pre]:max-h-none" />
            </div>
          </SheetContent>
        </Sheet>
      </div>
      <div className="[&>[data-slot=card]]:h-full">
        <Comp />
      </div>
    </div>
  )
}
