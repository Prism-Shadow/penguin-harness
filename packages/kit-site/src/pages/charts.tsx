import * as React from "react"
import { Link, useParams } from "react-router"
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
import { loadCharts, loadChartSource, type Chart } from "../site/charts"
import { CodeView } from "../site/code"
import { useKept } from "../site/keep"
import { SectionChoice } from "../site/section-choice"
import { usePrefs, type Lang } from "../site/prefs"
import { useCopy } from "../site/use-copy"

/**
 * The chart gallery: a page per chart type (`/charts/<type>`), the type's interactive chart across the
 * page, then a grid of variants. Each variant is one self-contained file under src/charts (`<type>-<variant>.tsx`) exporting the chart
 * as its default, a `title` and a `description`; the grid reads them by globbing, so a new file
 * appears with no registration. Like the component demos, a chart speaks the site language: the
 * `?zh` import is the same file with its copy swapped for the Chinese in src/examples/zh.json.
 */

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
    docs: "Documentation",
    types: "Chart types",
    copy: "Copy code",
    copied: "Copied",
    viewCode: "View code",
  },
  zh: {
    title: "为 Agent 仪表盘准备的图表",
    lead: "基于 Recharts，使用组件库的图表配色。",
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
  const ofType = useKept(`charts:${type.id}:${lang}`, () => loadCharts(type.id, lang))
  const hero = ofType.find((c) => c.name.endsWith("-interactive"))
  const rest = ofType.filter((c) => c !== hero)
  if (param && !found) return <NotFound />

  return (
    <div className="flex flex-1 flex-col" data-page="charts">
      <PageHero
        title={t.title}
        lead={t.lead}
        actions={
          <Link to="/docs/components/chart" className={buttonVariants({ variant: "secondary", size: "lg" })}>
            {t.docs}
          </Link>
        }
      />
      <section id="charts" className="mx-auto w-full max-w-[1400px] scroll-mt-6 px-(--site-page-px) pb-20">
        <SectionChoice section="charts" label={t.types} />
        <div className="flex flex-col gap-10">
          {hero ? <ChartCell chart={hero} type={type} /> : null}
          <div className="grid gap-x-6 gap-y-10 grid-cols-[repeat(auto-fill,minmax(min(20rem,100%),1fr))]">
            {rest.map((c) => (
              <ChartCell key={c.name} chart={c} type={type} />
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}

function ChartCell({ chart, type }: { chart: Chart; type: (typeof TYPES)[number] }) {
  const { lang } = usePrefs()
  const t = STRINGS[lang]
  const { copied, copy } = useCopy()
  const Icon = type.icon
  const variant = variantOf(chart.title)
  const { Comp } = chart
  return (
    <div className="flex min-w-0 flex-col gap-2" data-chart={chart.name}>
      {/* A name too long for the row, at the largest text, has a row of its own. */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="text-muted-foreground me-auto flex items-center gap-1.5 text-sm">
          <Icon className="size-3.5 shrink-0" aria-hidden />
          <span>{variant[lang]}</span>
        </span>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label={copied ? t.copied : t.copy} onClick={() => copy(loadChartSource(chart.name))} />
            }
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </TooltipTrigger>
          <TooltipContent>{copied ? t.copied : t.copy}</TooltipContent>
        </Tooltip>
        <span role="status" aria-live="polite" className="sr-only">
          {copied ? t.copied : ""}
        </span>
        <Sheet>
          <SheetTrigger render={<Button variant="outline" size="sm" />}>{t.viewCode}</SheetTrigger>
          <SheetContent side="right" className="w-full gap-0 sm:max-w-2xl">
            <SheetHeader>
              <SheetTitle lang="en">{chart.title}</SheetTitle>
              <SheetDescription className="font-mono text-xs">src/charts/{chart.name}.tsx</SheetDescription>
            </SheetHeader>
            <div lang="en" className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              <React.Suspense>
                <ChartCode name={chart.name} />
              </React.Suspense>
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

function ChartCode({ name }: { name: string }) {
  return <CodeView code={useKept(`chart-source:${name}`, () => loadChartSource(name))} className="[&_pre]:max-h-none" />
}
