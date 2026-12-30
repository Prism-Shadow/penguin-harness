import * as React from "react"
import { BarChart, CartesianGrid, ReferenceArea, XAxis, YAxis } from "recharts"
import {
  AnimatedNumber,
  Button,
  ChartBar,
  ChartContainer,
  ChartKey,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  SearchInput,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "../site/prefs"

const agents = [
  { id: "agent_coder", name: "Coder", color: "var(--kind-1)" },
  { id: "agent_reviewer", name: "Reviewer", color: "var(--kind-3)" },
  { id: "agent_docs", name: "Writer", color: "var(--kind-4)" },
] as const
type AgentId = (typeof agents)[number]["id"]
const nameOf = Object.fromEntries(agents.map((a) => [a.id, a.name])) as Record<AgentId, string>

/** What the three did, by turns: each chat takes the next title of its Agent. */
const titles: Record<AgentId, Record<Lang, string>[]> = {
  agent_coder: [
    { en: "Move settings to Field", zh: "设置表单迁移到 Field" },
    { en: "Fix the flaky upload test", zh: "修复不稳定的上传测试" },
    { en: "Keep the draft when the window closes", zh: "关窗口时保留草稿" },
    { en: "Bump Vite and fix the build", zh: "升级 Vite 并修好构建" },
    { en: "Drag files into the message box", zh: "把文件拖进输入框" },
  ],
  agent_reviewer: [
    { en: "Review pull request #408", zh: "审查拉取请求 #408" },
    { en: "Audit the theme importer", zh: "审查主题导入器" },
    { en: "Nightly dependency audit", zh: "每晚依赖审计" },
  ],
  agent_docs: [
    { en: "Translate the install guide", zh: "翻译安装指南" },
    { en: "Draft release notes for 0.3", zh: "起草 0.3 的发布说明" },
    { en: "Answer a question about proxies", zh: "回答一个代理服务器的问题" },
  ],
}
/** Dollars a chat, day by day, for the last two weeks: Coder, Reviewer, Writer. */
const spent: [number[], number[], number[]][] = [
  [[3.4, 1.2], [1.1], [0.6]],
  [[2.6], [2.2, 0.8], [0.9]],
  [[4.8, 1.9], [1.4], []],
  [[1.3], [0.7], [1.6]],
  [[0.9], [], [0.4]],
  [[5.2, 2.7, 1.1], [1.8], [0.7]],
  [[3.1, 0.8], [2.4], [1.2, 0.5]],
  [[6.4, 2.2], [3.1, 0.9], [0.8]],
  [[2.9], [1.2], [0.5]],
  [[4.1, 1.5], [0.6], [1.9]],
  [[1.8], [0.9], []],
  [[0.6], [0.4], [0.3]],
  [[3.7, 2.4], [2.6], [1.1]],
  [[4.4, 1.6], [1.9, 0.7], [0.9]],
]
const LAST = new Date(2026, 5, 30)
const dayOf = (i: number) => new Date(LAST.getFullYear(), LAST.getMonth(), LAST.getDate() - (spent.length - 1 - i))

interface Chat {
  key: string
  day: number
  agent: AgentId
  title: Record<Lang, string>
  cost: number
}
const turn: Record<AgentId, number> = { agent_coder: 0, agent_reviewer: 0, agent_docs: 0 }
const chats: Chat[] = spent.flatMap((byAgent, day) =>
  byAgent.flatMap((costs, a) =>
    costs.map((cost, n) => {
      const agent = agents[a].id
      const own = titles[agent]
      return { key: `${day}-${agent}-${n}`, day, agent, title: own[turn[agent]++ % own.length], cost }
    })
  )
)

const copy = {
  en: {
    total: "spent in two weeks",
    onDay: (d: string) => `spent on ${d}`,
    everyone: "All Agents",
    days: "Two weeks",
    day: "Day",
    who: "Agent",
    search: "Search chats",
    limit: "Daily limit",
    over: (n: number) => (n === 1 ? "1 day over it" : `${n} days over it`),
    chat: "Chat",
    cost: "Cost",
    none: "No chats found",
    noneHint: "Try another word or another day.",
    chart: "Dollars a day, by Agent",
    all: (n: number) => `Show all ${n} chats`,
    fewer: "Show fewer",
  },
  zh: {
    total: "两周花费",
    onDay: (d: string) => `${d}花费`,
    everyone: "全部 Agent",
    days: "最近两周",
    day: "日期",
    who: "Agent",
    search: "搜索对话",
    limit: "每日上限",
    over: (n: number) => `超了 ${n} 天`,
    chat: "对话",
    cost: "费用",
    none: "没有找到对话",
    noneHint: "换个词，或换一天试试。",
    chart: "每天的花费，按 Agent",
    all: (n: number) => `显示全部 ${n} 个对话`,
    fewer: "收起",
  },
} satisfies Record<Lang, unknown>

const dollars = (n: number) => `$${n.toFixed(2)}`
const config: ChartConfig = Object.fromEntries(agents.map((a) => [a.id, { label: a.name, color: a.color }]))

const dateOf = (i: number, lang: Lang) => dayOf(i).toLocaleDateString(lang === "zh" ? "zh-CN" : "en", { month: "short", day: "numeric" })
/** The top of the chart, in dollars. */
const TOP = 15

interface Day {
  day: number
  sum: number
  [agent: string]: number
}

/** What the Agents cost: the chart, the filters, the limit and the table are one screen and act on each other. */
export function UsageScreen() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const [who, setWho] = React.useState<"all" | AgentId>("all")
  const [query, setQuery] = React.useState("")
  const [day, setDay] = React.useState<number | null>(null)
  const [limit, setLimit] = React.useState(8)
  // The control answers first; the table and then the chart follow it, each in a step of its own.
  const asked = React.useMemo(() => ({ who, query, day }), [who, query, day])
  const listed = React.useDeferredValue(asked)
  const drawn = React.useDeferredValue(listed)

  const rows = React.useMemo(
    () => find(listed.who, listed.query, lang).filter((c) => listed.day === null || c.day === listed.day).sort((a, b) => b.day - a.day || b.cost - a.cost),
    [listed, lang]
  )
  const daily = React.useMemo(() => byDay(find(drawn.who, drawn.query, lang)), [drawn.who, drawn.query, lang])
  const over = daily.filter((d) => d.sum > limit).length
  const dayItems = React.useMemo(
    () => [{ value: "all", label: t.days }, ...spent.map((_, i) => ({ value: String(i), label: dateOf(i, lang) })).reverse()],
    [t, lang]
  )
  const pickDay = React.useCallback((i: number) => setDay((was) => (was === i ? null : i)), [])

  return (
    <div className="grid gap-x-10 gap-y-8 @3xl/page:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-6">
        <Filters who={who} setWho={setWho} day={day} setDay={setDay} dayItems={dayItems} t={t} />
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div>
            <p className="text-5xl leading-none tabular-nums">
              <Sum value={rows.reduce((sum, c) => sum + c.cost, 0)} />
            </p>
            <p className="mt-2 text-sm text-muted-foreground">{day === null ? t.total : t.onDay(dateOf(day, lang))}</p>
          </div>
          <div className="flex w-56 flex-col gap-2.5">
            <p className="flex justify-between gap-3 text-sm">
              <span>
                {t.limit} <span className="tabular-nums">${limit}</span>
              </span>
              <span className="text-muted-foreground tabular-nums">{t.over(over)}</span>
            </p>
            <Slider aria-label={t.limit} min={2} max={14} step={1} value={[limit]} onValueChange={(v) => setLimit(Array.isArray(v) ? v[0] : v)} />
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <div className="relative h-64">
            <Bars daily={daily} day={drawn.day} onDay={pickDay} />
            {/* Over the chart's own field (inside its axes), as high as it: a step of the slider moves one layer. */}
            <div aria-hidden className="pointer-events-none absolute start-9 end-0 top-2 bottom-7.5">
              <div
                className="h-full border-t border-dashed border-foreground transition-[translate] duration-(--duration-spring-spatial-fast) ease-(--ease-spring-spatial-fast) motion-reduce:transition-none"
                style={{ translate: `0 ${(1 - limit / TOP) * 100}%` }}
              />
            </div>
          </div>
          <ChartKey items={agentKeys} />
        </div>
      </div>
      {/* As high with few rows as with the first ones of many: what is under it keeps its place. */}
      <div className="@container/chats flex min-h-[29rem] min-w-0 flex-col gap-3">
        <SearchInput aria-label={t.search} placeholder={t.search} value={query} onValueChange={setQuery} />
        <Chats rows={rows} swapKey={`${listed.who} ${listed.day} ${listed.query}`} />
      </div>
    </div>
  )
}

const find = (who: "all" | AgentId, query: string, lang: Lang) =>
  chats.filter((c) => (who === "all" || c.agent === who) && c.title[lang].toLowerCase().includes(query.trim().toLowerCase()))

const byDay = (found: Chat[]) =>
  spent.map((_, i): Day => {
    const of = found.filter((c) => c.day === i)
    return {
      day: i,
      sum: of.reduce((sum, c) => sum + c.cost, 0),
      ...Object.fromEntries(agents.map((a) => [a.id, of.filter((c) => c.agent === a.id).reduce((sum, c) => sum + c.cost, 0)])),
    }
  })

const agentKeys = agents.map((a) => ({ key: a.id, label: a.name, color: a.color }))

const Sum = React.memo(function Sum({ value }: { value: number }) {
  return <AnimatedNumber value={value} formatter={dollars} />
})

const Filters = React.memo(function Filters({
  who,
  setWho,
  day,
  setDay,
  dayItems,
  t,
}: {
  who: "all" | AgentId
  setWho: (who: "all" | AgentId) => void
  day: number | null
  setDay: (day: number | null) => void
  dayItems: { value: string; label: string }[]
  t: (typeof copy)[Lang]
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented value={who} onValueChange={(v) => setWho(v as typeof who)} aria-label={t.who}>
        <SegmentedItem value="all">{t.everyone}</SegmentedItem>
        {agents.map((a) => (
          <SegmentedItem key={a.id} value={a.id}>
            {a.name}
          </SegmentedItem>
        ))}
      </Segmented>
      <Select items={dayItems} value={day === null ? "all" : String(day)} onValueChange={(v) => setDay(v === "all" || v === null ? null : Number(v))}>
        <SelectTrigger aria-label={t.day}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {dayItems.map((d) => (
            <SelectItem key={d.value} value={d.value}>
              {d.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
})

const Bars = React.memo(function Bars({ daily, day, onDay }: { daily: Day[]; day: number | null; onDay: (day: number) => void }) {
  const { lang } = usePrefs()
  return (
    <ChartContainer config={config} aria-label={copy[lang].chart} className="aspect-auto size-full">
      <BarChart
        accessibilityLayer
        data={daily}
        margin={{ left: 0, right: 0, top: 8 }}
        onClick={({ activeTooltipIndex }) => {
          if (activeTooltipIndex != null) onDay(Number(activeTooltipIndex))
        }}
        className="cursor-pointer"
      >
        <CartesianGrid vertical={false} />
        <XAxis dataKey="day" tickFormatter={(i) => dateOf(i, lang)} tickLine={false} axisLine={false} minTickGap={20} />
        {/* The scale stands whatever is found, also when nothing is. */}
        <YAxis tickFormatter={(n) => `$${n}`} tickLine={false} axisLine={false} width={36} domain={[0, TOP]} ticks={[0, 5, 10, TOP]} allowDataOverflow />
        {day === null ? null : <ReferenceArea x1={day} x2={day} fill="var(--foreground)" fillOpacity={0.08} radius={8} zIndex={-1} />}
        {agents.map((a, i) => (
          <ChartBar key={a.id} dataKey={a.id} stackId="day" fill={a.color} maxBarSize={36} radius={i === agents.length - 1 ? [4, 4, 0, 0] : 0} />
        ))}
      </BarChart>
    </ChartContainer>
  )
})

/** The list is a part of the page and has no scrolling of its own: the newest rows, and all of them when asked for. */
const FEW = 8

/** A long list comes in slices, a frame each. */
function useSlices(total: number, of: string) {
  const [shown, setShown] = React.useState({ of, n: SLICE })
  if (shown.of !== of) setShown({ of, n: SLICE })
  React.useEffect(() => {
    if (shown.n >= total) return
    const frame = requestAnimationFrame(() => setShown((was) => ({ ...was, n: was.n + SLICE })))
    return () => cancelAnimationFrame(frame)
  }, [shown, total])
  return shown.n
}
const SLICE = 8

const Chats = React.memo(function Chats({ rows, swapKey }: { rows: Chat[]; swapKey: string }) {
  const [all, setAll] = React.useState(false)
  const shown = useSlices(all ? rows.length : Math.min(FEW, rows.length), swapKey)
  const { lang } = usePrefs()
  const t = copy[lang]
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t.chat}</TableHead>
            <TableHead className="w-20 @max-sm/chats:hidden">{t.who}</TableHead>
            <TableHead className="w-20">{t.day}</TableHead>
            <TableHead className="w-16 text-end">{t.cost}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody swapKey={swapKey}>
          {rows.slice(0, all ? shown : FEW).map((c) => (
            <TableRow key={c.key}>
              {/* Where a column more would leave the title no room, the Agent stands under it. */}
              <TableCell className="wrap-break-word whitespace-normal">
                {c.title[lang]}
                <span className="block text-muted-foreground @sm/chats:hidden">{nameOf[c.agent]}</span>
              </TableCell>
              <TableCell className="text-muted-foreground @max-sm/chats:hidden">{nameOf[c.agent]}</TableCell>
              <TableCell className="text-muted-foreground">{dateOf(c.day, lang)}</TableCell>
              <TableCell className="text-end tabular-nums">{dollars(c.cost)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length > FEW ? (
        <Button variant="ghost" size="sm" className="self-start" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t.fewer : t.all(rows.length)}
        </Button>
      ) : null}
      {rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t.none}</EmptyTitle>
            <EmptyDescription>{t.noneHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
    </>
  )
})
