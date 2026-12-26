import * as React from "react"
import { BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import {
  Button,
  Card,
  CardContent,
  ChartBar,
  ChartContainer,
  ChartKey,
  ChartTooltip,
  ChartTooltipContent,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  PageBar,
  PageFrame,
  PageHeader,
  PageHeaderContent,
  PageHeaderTitle,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stat,
  StatAction,
  StatDescription,
  StatLabel,
  StatUnit,
  StatValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Truncate,
  UsageBar,
  formatTokenCount,
  useKitLocale,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"

import { models as allModels, sessionCost, sessionList, todayCost, tokensByModel, usagePeriod, usd, type Lang } from "./demo-data"

export const meta: BlockMeta = {
  description: {
    en: "One figure, its chart by kind and where it went",
    zh: "一个主要数字、按类别堆叠的图表和明细",
  },
  category: "dashboard",
  featured: true,
  height: 900,
  replaces: "The Web App's Cost Center (library/observability/src/web/usage)",
}

type Measure = "cost" | "tokens"

const copy = {
  en: {
    title: "Cost Center",
    period: "Date range",
    days: (n: number) => `Last ${n} days`,
    model: "Model",
    allModels: "All models",
    measure: "Shown in the chart",
    more: (share: string, days: number) => `${share} more than the ${days} days before`,
    less: (share: string, days: number) => `${share} less than the ${days} days before`,
    cost: "Cost",
    tokens: "Tokens",
    chats: "Chats",
    today: "Today",
    share: "Share",
    day: (n: number) => `Jun ${n}`,
    byModel: "By model",
    costliest: "Chats that cost the most",
    chat: "Chat",
    nothing: (model: string) => `No chats on ${model} in this period`,
    showAll: "Show all models",
  },
  zh: {
    title: "成本中心",
    period: "日期范围",
    days: (n: number) => `近 ${n} 天`,
    model: "模型",
    allModels: "全部模型",
    measure: "图表显示",
    more: (share: string, days: number) => `比前 ${days} 天多 ${share}`,
    less: (share: string, days: number) => `比前 ${days} 天少 ${share}`,
    cost: "成本",
    tokens: "Token",
    chats: "对话",
    today: "今日",
    share: "占比",
    day: (n: number) => `6 月 ${n} 日`,
    byModel: "按模型排行",
    costliest: "成本最高的对话",
    chat: "对话",
    nothing: (model: string) => `这段时间没有使用 ${model} 的对话`,
    showAll: "显示全部模型",
  },
}

function useLang(): Lang {
  return useKitLocale() === "zh" ? "zh" : "en"
}

// A model keeps its colour whatever is chosen. `--kind-…` are the colours for kinds, any two of which read apart.
const models = [allModels.opus, allModels.sonnet, allModels.haiku, allModels.gpt, allModels.gemini].map((m, i) => ({
  ...m,
  color: `var(--kind-${i + 1})`,
}))

/** What the page shows for a period and a model ("all" or a model's id). */
function useUsage(days: 7 | 30, model: string) {
  return React.useMemo(() => {
    const all = usagePeriod(days)
    const month = tokensByModel.reduce((sum, m) => sum + m.tokens, 0)
    const share = all.tokens / 1_000_000 / month
    const rows = models.flatMap((m) => {
      const used = tokensByModel.find((row) => row.model === m.short)
      if (!used || (model !== "all" && m.id !== model)) return []
      return [{ id: m.id as string, name: m.name, color: m.color, tokens: used.tokens * share * 1_000_000, cost: Math.round(used.cost * share * 100) / 100 }]
    })
    const cost = rows.reduce((sum, m) => sum + m.cost, 0)
    const total = all.daily.reduce((sum, d) => sum + d.input + d.output, 0)
    return {
      cost,
      change: all.cost / all.previous.cost - 1,
      tokens: rows.reduce((sum, m) => sum + m.tokens, 0),
      chats: Math.round((all.sessions * cost) / all.cost),
      rows,
      /** A day's bar is one part for each model. */
      daily: (measure: Measure) =>
        all.daily.map((d) => ({
          day: d.day,
          ...Object.fromEntries(rows.map((m) => [m.id, (m[measure] * (d.input + d.output)) / total])),
        })),
      costliest: sessionList
        .filter((s) => s.tokensK && (model === "all" || s.model === model))
        .sort((a, b) => sessionCost(b) - sessionCost(a))
        .slice(0, 5),
    }
  }, [days, model])
}

export default function DashboardBlock() {
  const lang = useLang()
  const t = copy[lang]
  const [period, setPeriod] = React.useState("7")
  const [model, setModel] = React.useState("all")
  const [measure, setMeasure] = React.useState<Measure>("cost")
  const days = period === "7" ? 7 : 30
  const usage = useUsage(days, model)
  const figure = (value: number) => (measure === "cost" ? usd(value) : formatTokenCount(value))
  const periods = ["7", "30"].map((value) => ({ value, label: t.days(Number(value)) }))
  const choices = [{ label: t.allModels, value: "all" }, ...models.map((m) => ({ label: m.name, value: m.id as string }))]

  return (
    <PageBar className="h-svh">
      <PageFrame contentClassName="gap-6">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{t.title}</PageHeaderTitle>
          </PageHeaderContent>
        </PageHeader>
        <div className="flex flex-wrap gap-2">
          <Filter label={t.period} items={periods} value={period} onChange={setPeriod} />
          <Filter label={t.model} items={choices} value={model} onChange={setModel} />
        </div>
        {usage.rows.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t.nothing(choices.find((m) => m.value === model)?.label ?? "")}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => setModel("all")}>
                {t.showAll}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <Card>
              <CardContent className="flex flex-col gap-4">
                {/* The figure the page is opened for, against the time before. The others are a quiet line. */}
                <Stat size="lg">
                  <StatLabel>{t.days(days)}</StatLabel>
                  <StatValue>
                    {usd(usage.cost)}
                    {/* Only the total is known for the period before. */}
                    {model === "all" ? (
                      <StatUnit>{(usage.change < 0 ? t.less : t.more)(`${Math.abs(usage.change * 100).toFixed(1)}%`, days)}</StatUnit>
                    ) : null}
                  </StatValue>
                  <StatAction>
                    <Segmented size="sm" value={measure} onValueChange={(value) => setMeasure(value as Measure)} aria-label={t.measure}>
                      <SegmentedItem value="cost">{t.cost}</SegmentedItem>
                      <SegmentedItem value="tokens">{t.tokens}</SegmentedItem>
                    </Segmented>
                  </StatAction>
                  <StatDescription className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                    <span>
                      {t.tokens} {formatTokenCount(usage.tokens)}
                    </span>
                    <span>
                      {t.chats} {usage.chats.toLocaleString("en")}
                    </span>
                    {model === "all" ? (
                      <span>
                        {t.today} {usd(todayCost)}
                      </span>
                    ) : null}
                  </StatDescription>
                </Stat>
                <DailyChart data={usage.daily(measure)} rows={usage.rows} figure={figure} />
              </CardContent>
            </Card>

            <UsageTable
              title={t.byModel}
              first={t.model}
              rows={usage.rows.map((m) => ({ key: m.id, name: m.name, color: m.color, tokens: m.tokens, cost: m.cost })).sort((a, b) => b.cost - a.cost)}
            />
            {usage.costliest.length > 0 ? (
              <UsageTable
                title={t.costliest}
                first={t.chat}
                rows={usage.costliest.map((s) => ({
                  key: s.id,
                  name: s.title[lang],
                  color: models.find((m) => m.id === s.model)?.color,
                  tokens: (s.tokensK ?? 0) * 1000,
                  cost: sessionCost(s),
                }))}
              />
            ) : null}
          </>
        )}
      </PageFrame>
    </PageBar>
  )
}

function Filter({ label, items, value, onChange }: { label: string; items: { value: string; label: string }[]; value: string; onChange: (value: string) => void }) {
  return (
    <Select items={items} value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

type Kind = { id: string; name: string; color: string }

/** A bar a day, stacked by model. The key under it wraps on a phone and takes no room of the plot. */
function DailyChart({ data, rows, figure }: { data: { day: number }[]; rows: Kind[]; figure: (value: number) => string }) {
  const t = copy[useLang()]
  const config: ChartConfig = Object.fromEntries(rows.map((m) => [m.id, { label: m.name, color: m.color }]))
  return (
    <div className="flex flex-col gap-3">
      <ChartContainer config={config} className="aspect-auto h-64 w-full">
        <BarChart accessibilityLayer data={data}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" tickFormatter={t.day} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tickFormatter={figure} tickLine={false} axisLine={false} width={52} />
          <ChartTooltip
            content={
              <ChartTooltipContent labelFormatter={(_, items) => t.day(items?.[0]?.payload?.day)} valueFormatter={(value) => figure(Number(value))} />
            }
          />
          {rows.map((m, i) => (
            <ChartBar key={m.id} dataKey={m.id} stackId="day" fill={m.color} maxBarSize={72} radius={i === rows.length - 1 ? [4, 4, 0, 0] : 0} />
          ))}
        </BarChart>
      </ChartContainer>
      <ChartKey items={rows.map((m) => ({ key: m.id, label: m.name, color: m.color }))} />
    </div>
  )
}

/** Where it went, the largest first: the bars share one scale, in the colours of the chart. */
function UsageTable({ title, first, rows }: { title: string; first: string; rows: { key: string; name: string; color?: string; tokens: number; cost: number }[] }) {
  const lang = useLang()
  const t = copy[lang]
  const largest = Math.max(...rows.map((row) => row.cost))
  return (
    <Section>
      <SectionHeader>
        <SectionTitle>{title}</SectionTitle>
      </SectionHeader>
      <SectionContent>
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead>{first}</TableHead>
              <TableHead className="w-1/4">
                <span className="sr-only">{t.share}</span>
              </TableHead>
              <TableHead className="hidden w-24 text-end sm:table-cell">{t.tokens}</TableHead>
              <TableHead className="w-24 text-end">{t.cost}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell>
                  <Truncate>{row.name}</Truncate>
                </TableCell>
                <TableCell>
                  <UsageBar
                    size="sm"
                    label={row.name}
                    max={largest}
                    items={[{ key: row.key, label: t.cost, value: row.cost, display: usd(row.cost), color: row.color }]}
                  />
                </TableCell>
                <TableCell className="hidden text-end text-muted-foreground tabular-nums sm:table-cell">{formatTokenCount(row.tokens)}</TableCell>
                <TableCell className="text-end tabular-nums">{usd(row.cost)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </SectionContent>
    </Section>
  )
}
