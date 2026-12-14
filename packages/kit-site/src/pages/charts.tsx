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
import { chartTypes } from "../site/chart-types"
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

/**
 * The eyebrow over each card names its variant, as ui.shadcn.com does ("Area Chart - Stacked"): the
 * part of the chart file's `title` after the dash, in sentence case, with its Chinese. A plain chart
 * (no dash) is "Basic".
 */
const variantZh: Record<string, string> = {
  basic: "基础",
  linear: "直线",
  interactive: "可交互",
  legend: "图例",
  step: "阶梯",
  multiple: "多系列",
  dots: "数据点",
  horizontal: "横向",
  "lines only": "仅线条",
  area: "面积",
  "label formatter": "格式化标签",
  stacked: "堆叠",
  gradient: "渐变",
  negative: "负值",
  label: "标签",
  donut: "环形",
  grid: "网格",
  default: "默认",
  "no indicator": "无指示符",
  text: "中心数值",
  "donut with text": "环形带数字",
  icons: "图标",
  "line indicator": "线形指示符",
}
function variantOf(title: string) {
  const v = (title.split(" - ")[1] ?? "Basic").toLowerCase()
  return { en: v.charAt(0).toUpperCase() + v.slice(1), zh: variantZh[v] ?? v }
}

const isPlain = (n: string) => /-(default|simple)$/.test(n)
const name = (p: string) => p.replace(/^.*\//, "").replace(/\.tsx$/, "")

const charts = Object.entries(modules)
  .map(([p, m]) => ({
    name: name(p),
    Comp: { en: m.default, zh: modulesZh[p]?.default ?? m.default } satisfies Record<Lang, React.ComponentType>,
    title: m.title ?? name(p),
    variant: variantOf(m.title ?? ""),
    source: sources[p] ?? "",
  }))
  // The plain chart of each type leads its grid, as on ui.shadcn.com; the variants follow by name.
  .sort((a, b) => Number(isPlain(b.name)) - Number(isPlain(a.name)) || a.name.localeCompare(b.name))

const icons: Record<string, LucideIcon> = {
  area: AreaChartIcon,
  bar: BarChart3Icon,
  line: LineChartIcon,
  pie: PieChartIcon,
  radar: RadarIcon,
  radial: PieChartIcon,
  scatter: ChartScatterIcon,
  sparkline: ActivityIcon,
  tooltip: MessageSquareTextIcon,
}
const TYPES = chartTypes.map((x) => ({ ...x, icon: icons[x.id] }))

const STRINGS = {
  en: {
    title: "Charts for agent dashboards",
    lead: "Built on Recharts, in the kit’s chart colors.",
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
      <section id="charts" className="mx-auto w-full max-w-[1400px] scroll-mt-16 px-(--site-page-px) pb-20">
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
          <span className="truncate">{chart.variant[lang]}</span>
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
