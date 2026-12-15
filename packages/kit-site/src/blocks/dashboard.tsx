// copy-ignore 40: the descriptions give a scope or a unit (all models, millions of tokens)
import * as React from "react"
import { HourglassIcon, ListFilterIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react"
// PenguinHarness's own sidebar draws Kubai icons through NavIcon, destinations in colour and controls in line, toggle included.
import {
  ActivityIcon,
  BrainIcon,
  CpuIcon,
  GridIcon,
  MessageCircleIcon,
  ServerIcon,
} from "kubai-icons-react"
import {
  ChevronsUpDownIcon,
  SidebarIcon,
} from "kubai-icons-react/line"
import { NavIcon } from "../site/nav-icon"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts"

import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  Checkbox,
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Segmented,
  SegmentedItem,
  Separator,
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  Stat,
  StatAction,
  StatDescription,
  StatLabel,
  StatValue,
  StatusIcon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useKitLocale,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"
import {
  activeSessions,
  machineName,
  machines as allMachines,
  models as allModels,
  person,
  projects,
  sessionAge,
  sessionCost,
  sessions as allSessions,
  tokensLabel,
  percentChange,
  usagePeriod,
  usd,
  waitingSessions,
  type Lang,
  type Session,
  type UsagePeriod,
  zhSpaced,
} from "./demo-data"

export const meta: BlockMeta = {
  description: {
    en: "Usage console with charts",
    zh: "带图表的用量控制台",
  },
  category: "dashboard",
  featured: true,
  height: 820,
  replaces: "LobeHub dashboard: ConsoleShell, FilterSidebar, FilterStrip, ChartGrid",
}

type RunState = Session["status"]
type Period = "7d" | "30d"

/** What a period's stats are built from (demo-data.ts): its tokens, cost and sessions. */
type Usage = UsagePeriod

// The one session waiting for an approval, and where it waits.
const waiting = waitingSessions[0]

const copy = {
  en: {
    scope: "All projects",
    projectCount: (n: number) => `${n} projects`,
    console: "Console",
    nav: ["Overview", "Chats", "Machines", "Models", "Usage"],
    title: "Usage",
    period: "Period",
    periods: { "7d": "7 days", "30d": "30 days" } as Record<Period, string>,
    model: "Model",
    allModels: "All models",
    filters: "Filters",
    machines: "Machines",
    status: "Status",
    apply: "Apply filters",
    reset: "Reset",
    stats: (u: Usage) => [
      { label: "Tokens", value: tokensLabel(u.tokens, "en"), trend: percentChange(u.tokens, u.previous.tokens), up: true, headline: `Up ${tokensUp(u, "en")} on last ${u.days === 7 ? "week" : "month"}`, note: "Input and output, all models" },
      { label: "Cost", value: usd(u.cost), trend: percentChange(u.cost, u.previous.cost), up: u.cost > u.previous.cost, headline: "Most of it on Opus", trendHeadline: false, note: `${usd(u.cost / u.sessions)} per chat on average` },
      { label: "Chats", value: u.sessions.toLocaleString("en"), trend: percentChange(u.sessions, u.previous.sessions), up: u.sessions > u.previous.sessions, headline: "Fewer, longer chats", note: "Median run 6.4 min" },
      { label: "Approvals waiting", value: String(waitingSessions.length), queue: `${waitingSessions.length} new`, headline: `Waiting ${sessionAge(waiting, "en", true)}`, note: `On ${machineName(allMachines[waiting.machine], "en").replace("This", "this")}` },
    ],
    daily: "Tokens per day",
    dailyLead: "Thousands of tokens",
    input: "Input",
    output: "Output",
    day: (n: number) => `Jun ${n}`,
    byModel: "By model",
    byModelLead: "Millions of tokens",
    tokensM: "Tokens (M)",
    recent: "Top chats this period",
    cols: { session: "Chat", model: "Model", status: "Status", tokens: "Tokens", cost: "Cost" },
    states: { running: "Running", waiting: "Waiting", done: "Done", failed: "Failed" } as Record<RunState, string>,
  },
  zh: {
    scope: "全部 Project",
    projectCount: (n: number) => `${n} 个 Project`,
    console: "控制台",
    nav: ["概览", "对话", "机器", "模型", "用量"],
    title: "用量",
    period: "时间范围",
    periods: { "7d": "7 天", "30d": "30 天" } as Record<Period, string>,
    model: "模型",
    allModels: "全部模型",
    filters: "筛选",
    machines: "机器",
    status: "状态",
    apply: "应用筛选",
    reset: "重置",
    stats: (u: Usage) => [
      { label: "Token", value: tokensLabel(u.tokens, "zh"), trend: percentChange(u.tokens, u.previous.tokens), up: true, headline: `比上${u.days === 7 ? "周" : "月"}多 ${tokensUp(u, "zh")}`, note: "输入和输出，全部模型" },
      { label: "费用", value: usd(u.cost), trend: percentChange(u.cost, u.previous.cost), up: u.cost > u.previous.cost, headline: "大部分花在 Opus 上", trendHeadline: false, note: `平均每个对话 ${usd(u.cost / u.sessions)}` },
      { label: "对话", value: u.sessions.toLocaleString("en"), trend: percentChange(u.sessions, u.previous.sessions), up: u.sessions > u.previous.sessions, headline: "对话更少，但更长", note: "运行时长中位数 6.4 分钟" },
      { label: "待审批", value: String(waitingSessions.length), queue: `新增 ${waitingSessions.length} 条`, headline: `已等 ${sessionAge(waiting, "zh")}`, note: zhSpaced("在", machineName(allMachines[waiting.machine], "zh"), "上") },
    ],
    daily: "每日 Token",
    dailyLead: "单位：千 Token",
    input: "输入",
    output: "输出",
    day: (n: number) => `6 月 ${n} 日`,
    byModel: "按模型",
    byModelLead: "单位：百万 Token",
    tokensM: "Token（百万）",
    recent: "本周期用量最多的对话",
    cols: { session: "对话", model: "模型", status: "状态", tokens: "Token", cost: "费用" },
    states: { running: "运行中", waiting: "等待中", done: "已完成", failed: "失败" } as Record<RunState, string>,
  },
}
type Copy = (typeof copy)["en"]

function useLang(): Lang {
  return useKitLocale() === "zh" ? "zh" : "en"
}

function useCopy(): Copy {
  return copy[useLang()]
}

/** How many more tokens than the period before: 676k / 68 万 for a week, 2M / 200 万 for a month. */
function tokensUp(u: Usage, lang: Lang) {
  const n = u.tokens - u.previous.tokens
  if (lang === "zh") return `${Math.round(n / 10_000)} 万`
  return n < 1_000_000 ? `${Math.round(n / 1000)}k` : `${Math.round(n / 100_000) / 10}M`
}

const navIcons = [GridIcon, MessageCircleIcon, ServerIcon, BrainIcon, ActivityIcon]

// The chart's ticks for each period: a week a day apart, a month a week apart.
const dailyTicks: Record<Period, number[]> = { "7d": [24, 26, 28, 30], "30d": [1, 8, 15, 22, 29] }

// The sessions that used the most tokens, most first; each costs its tokens at its model's rate.
const topSessions = Object.values(allSessions)
  .filter((s) => s.tokensK != null)
  .sort((a, b) => (b.tokensK ?? 0) - (a.tokensK ?? 0))

const iconStatus = { running: "running", waiting: "pending", done: "success", failed: "error" } as const

/** One badge style for every state, as in shadcn's tables: an outline badge whose icon carries the color. */
function StatusBadge({ status }: { status: RunState }) {
  const t = useCopy()
  return (
    <Badge variant="outline" className="text-muted-foreground gap-1 px-1.5">
      <StatusIcon status={iconStatus[status]} className="size-3" />
      {t.states[status]}
    </Badge>
  )
}

function FiltersSheet() {
  const t = useCopy()
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const machines = [allMachines.local, allMachines.buildBox, allMachines.gpuRunner].map((m) => machineName(m, lang))
  return (
    <Sheet>
      {/* Below sm the trigger is its icon, so the toolbar stays on one row. */}
      <SheetTrigger render={<Button variant="outline" size="sm" aria-label={t.filters} className="max-sm:size-7 max-sm:px-0" />}>
        <ListFilterIcon />
        <span className="max-sm:sr-only">{t.filters}</span>
      </SheetTrigger>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>{t.filters}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-6 overflow-y-auto px-4">
          <FieldSet>
            <FieldLegend variant="label">{t.machines}</FieldLegend>
            <FieldGroup className="gap-3">
              {machines.map((m, i) => (
                <Field key={m} orientation="horizontal">
                  <Checkbox id={`machine-${i}`} defaultChecked={i < 2} />
                  <FieldLabel htmlFor={`machine-${i}`} className="font-normal">
                    {m}
                  </FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
          <FieldSet>
            <FieldLegend variant="label">{t.status}</FieldLegend>
            <FieldGroup className="gap-3">
              {(Object.keys(t.states) as RunState[]).map((s, i) => (
                <Field key={s} orientation="horizontal">
                  <Checkbox id={`status-${i}`} defaultChecked />
                  <FieldLabel htmlFor={`status-${i}`} className="font-normal">
                    {t.states[s]}
                  </FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
        </div>
        <SheetFooter>
          <Button>{t.apply}</Button>
          <Button variant="outline">{t.reset}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

function AppSidebar() {
  const t = useCopy()
  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg">
              <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                <NavIcon icon={CpuIcon} />
              </div>
              <div className="grid flex-1 text-start text-sm leading-tight">
                <span className="truncate font-medium">{t.scope}</span>
                <span className="text-muted-foreground truncate text-xs">{t.projectCount(projects.length)}</span>
              </div>
              <NavIcon icon={ChevronsUpDownIcon} className="ms-auto" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t.console}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {t.nav.map((title, i) => {
                const Icon = navIcons[i]
                return (
                  <SidebarMenuItem key={title}>
                    <SidebarMenuButton isActive={i === 4} tooltip={title}>
                      <NavIcon icon={Icon} />
                      <span>{title}</span>
                    </SidebarMenuButton>
                    {i === 1 ? <SidebarMenuBadge>{activeSessions.length}</SidebarMenuBadge> : null}
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg">
              <Avatar className="size-8 rounded-lg">
                <AvatarFallback className="rounded-lg" />
              </Avatar>
              <div className="grid flex-1 text-start text-sm leading-tight">
                <span className="truncate font-medium">{person.name}</span>
                <span className="text-muted-foreground truncate text-xs">{person.email}</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

export default function DashboardBlock() {
  const lang = useLang()
  const t = copy[lang]
  const [period, setPeriod] = React.useState<Period>("30d")
  // The period drives the stats and the chart (demo-data.ts `usagePeriod`).
  const usage = usagePeriod(period === "7d" ? 7 : 30)
  const models = [
    { label: t.allModels, value: "all" },
    // Every model the By model chart counts.
    ...[allModels.opus, allModels.sonnet, allModels.haiku, allModels.gpt].map((m) => ({ label: m.short, value: m.id })),
  ]
  const dailyConfig = {
    input: { label: t.input, color: "var(--chart-1)" },
    output: { label: t.output, color: "var(--chart-3)" },
  } satisfies ChartConfig
  const byModelConfig = {
    tokens: { label: t.tokensM, color: "var(--chart-1)" },
  } satisfies ChartConfig
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4 lg:px-6">
          <SidebarTrigger className="-ms-1">
            <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
          </SidebarTrigger>
          <Separator orientation="vertical" className="me-2 data-vertical:h-4 data-vertical:self-center" />
          <h1 className="text-base font-medium">{t.title}</h1>
        </header>
        <div className="@container/main flex flex-1 flex-col gap-4 p-4 md:gap-6 lg:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented size="sm" value={period} onValueChange={(v) => setPeriod(v as Period)} aria-label={t.period}>
              {(["7d", "30d"] as const).map((k) => (
                <SegmentedItem key={k} value={k}>
                  {t.periods[k]}
                </SegmentedItem>
              ))}
            </Segmented>
            <Select items={models} defaultValue="all">
              <SelectTrigger size="sm" className="w-36 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1" aria-label={t.model}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {models.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FiltersSheet />
          </div>
          <div className="grid grid-cols-1 gap-4 @xl/main:grid-cols-2 @5xl/main:grid-cols-4">
            {t.stats(usage).map((s) => (
              <Stat key={s.label} variant="outline">
                <StatLabel>{s.label}</StatLabel>
                <StatValue className="tabular-nums">{s.value}</StatValue>
                <StatAction>
                  {/* A queue is not a trend: new approvals get a warning icon, not a rising arrow. */}
                  {"queue" in s ? (
                    <Badge variant="outline">
                      <HourglassIcon className="text-warning" />
                      {s.queue}
                    </Badge>
                  ) : (
                    <Badge variant="outline">
                      {s.up ? <TrendingUpIcon /> : <TrendingDownIcon />}
                      {s.trend}
                    </Badge>
                  )}
                </StatAction>
                <StatDescription className="flex flex-col gap-1.5">
                  <span className="text-foreground flex items-center gap-2 font-medium">
                    {s.headline}
                    {/* The arrow marks a trend; a headline that is not one ("Most of it on Opus") has none. */}
                    {"queue" in s || ("trendHeadline" in s && !s.trendHeadline) ? null : s.up ? (
                      <TrendingUpIcon className="size-4 shrink-0" />
                    ) : (
                      <TrendingDownIcon className="size-4 shrink-0" />
                    )}
                  </span>
                  <span>{s.note}</span>
                </StatDescription>
              </Stat>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-3">
            <Card className="@4xl/main:col-span-2">
              <CardHeader>
                <CardTitle>{t.daily}</CardTitle>
                <CardDescription>{t.dailyLead}</CardDescription>
              </CardHeader>
              <CardContent>
                <ChartContainer config={dailyConfig} className="aspect-auto h-60 w-full">
                  <AreaChart accessibilityLayer data={usage.daily} margin={{ left: 0, right: 28 }}>
                    <defs>
                      <linearGradient id="dashboard-fill-input" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-input)" stopOpacity={0.8} />
                        <stop offset="95%" stopColor="var(--color-input)" stopOpacity={0.1} />
                      </linearGradient>
                      <linearGradient id="dashboard-fill-output" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-output)" stopOpacity={0.8} />
                        <stop offset="95%" stopColor="var(--color-output)" stopOpacity={0.1} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} />
                    <YAxis tickLine={false} axisLine={false} width={36} tickCount={3} />
                    <XAxis
                      dataKey="day"
                      ticks={dailyTicks[period]}
                      interval={0}
                      tickLine={false}
                      axisLine={false}
                      tickMargin={8}
                      tickFormatter={(d: number) => t.day(d)}
                    />
                    <ChartTooltip
                      cursor={false}
                      content={<ChartTooltipContent indicator="dot" labelFormatter={(_, p) => t.day(p?.[0]?.payload?.day)} />}
                    />
                    <Area dataKey="output" type="natural" stackId="a" fill="url(#dashboard-fill-output)" stroke="var(--color-output)" isAnimationActive={false} />
                    <Area dataKey="input" type="natural" stackId="a" fill="url(#dashboard-fill-input)" stroke="var(--color-input)" isAnimationActive={false} />
                    <ChartLegend content={<ChartLegendContent />} />
                  </AreaChart>
                </ChartContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t.byModel}</CardTitle>
                <CardDescription>{t.byModelLead}</CardDescription>
              </CardHeader>
              <CardContent>
                <ChartContainer config={byModelConfig} className="aspect-auto h-60 w-full">
                  <BarChart accessibilityLayer data={usage.byModel} layout="vertical" margin={{ left: 0, right: 40 }}>
                    <CartesianGrid horizontal={false} />
                    <YAxis dataKey="model" type="category" tickLine={false} axisLine={false} width={56} />
                    <XAxis type="number" hide />
                    <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
                    <Bar dataKey="tokens" fill="var(--color-tokens)" radius={4} maxBarSize={28} isAnimationActive={false}>
                      <LabelList
                        dataKey="tokens"
                        position="right"
                        offset={8}
                        className="fill-foreground tabular-nums"
                        fontSize={12}
                        formatter={(v) => (typeof v === "number" ? v.toFixed(1) : v)}
                      />
                    </Bar>
                  </BarChart>
                </ChartContainer>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{t.recent}</CardTitle>
            </CardHeader>
            <CardContent className="@container/top">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.cols.session}</TableHead>
                    {/* In a card narrower than the five columns (32rem), the model and status move under the title, so Tokens and Cost stay in view. */}
                    <TableHead className="hidden @[32rem]/top:table-cell">{t.cols.model}</TableHead>
                    <TableHead className="hidden @[32rem]/top:table-cell">{t.cols.status}</TableHead>
                    <TableHead className="text-end">{t.cols.tokens}</TableHead>
                    <TableHead className="text-end">{t.cols.cost}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {topSessions.map((s) => (
                    <TableRow key={s.title.en}>
                      <TableCell className="whitespace-normal @[32rem]/top:whitespace-nowrap">
                        <div className="font-medium text-pretty">{s.title[lang]}</div>
                        <div className="text-muted-foreground text-xs">
                          <span className="hidden @[32rem]/top:inline">{s.project}</span>
                          <span className="@[32rem]/top:hidden">{`${allModels[s.model].short} · ${t.states[s.status]}`}</span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden @[32rem]/top:table-cell">{allModels[s.model].short}</TableCell>
                      <TableCell className="hidden @[32rem]/top:table-cell">
                        <StatusBadge status={s.status} />
                      </TableCell>
                      <TableCell className="text-end tabular-nums">{s.tokensK}k</TableCell>
                      <TableCell className="text-end tabular-nums">{usd(sessionCost(s))}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
