// copy-ignore 40: the descriptions give a scope or a unit (all models, millions of tokens)
import * as React from "react"
import { HourglassIcon, ListFilterIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react"
// PenguinHarness's own sidebar draws Kubai line icons at Lucide's size and stroke, toggle included.
import {
  ActivityIcon,
  BrainIcon,
  ChevronsUpDownIcon,
  CpuIcon,
  LayoutDashboardIcon,
  MessagesSquareIcon,
  ServerIcon,
  SidebarIcon,
} from "kubai-icons-react/line"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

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
  dailyTokensK,
  machineName,
  machines as allMachines,
  models as allModels,
  monthCost,
  monthSessions,
  person,
  tokensByModel,
  usd,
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

type RunState = "running" | "waiting" | "done" | "failed"

const copy = {
  en: {
    project: "Project",
    console: "Console",
    nav: ["Overview", "Sessions", "Machines", "Models", "Usage"],
    title: "Usage",
    period: "Period",
    periods: { "7d": "7 days", "30d": "30 days", "90d": "90 days" },
    model: "Model",
    allModels: "All models",
    filters: "Filters",
    machines: "Machines",
    status: "Status",
    apply: "Apply filters",
    reset: "Reset",
    stats: [
      { label: "Tokens", value: "18.4M", trend: "+12.5%", up: true, headline: "Up 2M on last period", note: "Input and output, all models" },
      { label: "Cost", value: usd(monthCost), trend: "+8.1%", up: true, headline: "Most of it on Opus", trendHeadline: false, note: `${usd(monthCost / monthSessions)} per session on average` },
      { label: "Sessions", value: "1,284", trend: "-4.2%", up: false, headline: "Fewer, longer sessions", note: "Median run 6.4 min" },
      { label: "Approvals waiting", value: "3", queue: "2 new", headline: "Oldest waiting 14 min", note: "On build-box-02 and this Mac" },
    ],
    daily: "Tokens per day",
    dailyLead: "Thousands of tokens",
    input: "Input",
    output: "Output",
    day: (n: number) => `Jun ${n}`,
    byModel: "By model",
    byModelLead: "Millions of tokens",
    tokensM: "Tokens (M)",
    recent: "Top sessions this period",
    cols: { session: "Session", model: "Model", status: "Status", tokens: "Tokens", cost: "Cost" },
    states: { running: "Running", waiting: "Waiting", done: "Done", failed: "Failed" } as Record<RunState, string>,
    sessions: [
      "Migrate settings forms to Field",
      "Fix flaky e2e in session list",
      "Draft release notes for 0.3",
      "Audit theme-pack importer",
      "Bump Base UI to 1.6",
    ],
  },
  zh: {
    project: "Project",
    console: "控制台",
    nav: ["概览", "会话", "机器", "模型", "用量"],
    title: "用量",
    period: "时间范围",
    periods: { "7d": "7 天", "30d": "30 天", "90d": "90 天" },
    model: "模型",
    allModels: "全部模型",
    filters: "筛选",
    machines: "机器",
    status: "状态",
    apply: "应用筛选",
    reset: "重置",
    stats: [
      { label: "Token", value: "1840 万", trend: "+12.5%", up: true, headline: "比上一周期多 200 万", note: "输入和输出，全部模型" },
      { label: "费用", value: usd(monthCost), trend: "+8.1%", up: true, headline: "大部分花在 Opus 上", trendHeadline: false, note: `平均每个会话 ${usd(monthCost / monthSessions)}` },
      { label: "会话", value: "1,284", trend: "-4.2%", up: false, headline: "会话更少，但更长", note: "运行时长中位数 6.4 分钟" },
      { label: "待审批", value: "3", queue: "新增 2 条", headline: "最早的已等 14 分钟", note: "在 build-box-02 和这台 Mac 上" },
    ],
    daily: "每日 Token",
    dailyLead: "单位：千 Token",
    input: "输入",
    output: "输出",
    day: (n: number) => `6 月 ${n} 日`,
    byModel: "按模型",
    byModelLead: "单位：百万 Token",
    tokensM: "Token（百万）",
    recent: "本周期用量最多的会话",
    cols: { session: "会话", model: "模型", status: "状态", tokens: "Token", cost: "费用" },
    states: { running: "运行中", waiting: "等待中", done: "已完成", failed: "失败" } as Record<RunState, string>,
    sessions: ["把设置表单迁移到 Field", "修复会话列表里不稳定的 e2e", "起草 0.3 的发布说明", "审查主题包导入器", "把 Base UI 升到 1.6"],
  },
}
type Copy = (typeof copy)["en"]

function useCopy(): Copy {
  return copy[useKitLocale() === "zh" ? "zh" : "en"]
}

const navIcons = [LayoutDashboardIcon, MessagesSquareIcon, ServerIcon, BrainIcon, ActivityIcon]
const kubai = { size: 16, strokeWidth: 1.75 } as const

// Thirty days of usage in thousands of tokens, adding up to the Tokens stat (demo-data.ts).
const daily = dailyTokensK
const dailyTicks = [1, 8, 15, 22, 29]

const byModel = tokensByModel

const sessions: { project: string; model: string; tokens: string; cost: string; status: RunState }[] = [
  { project: "penguin-harness", model: "Opus", tokens: "412k", cost: "$9.84", status: "running" },
  { project: "penguin-harness", model: "Sonnet", tokens: "188k", cost: "$1.92", status: "waiting" },
  { project: "docs", model: "Haiku", tokens: "54k", cost: "$0.11", status: "done" },
  { project: "theme-pack", model: "Opus", tokens: "306k", cost: "$7.25", status: "done" },
  { project: "penguin-harness", model: "Sonnet", tokens: "97k", cost: "$0.98", status: "failed" },
]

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
                <CpuIcon {...kubai} className="size-4" />
              </div>
              <div className="grid flex-1 text-start text-sm leading-tight">
                <span className="truncate font-medium">penguin-harness</span>
                <span className="text-muted-foreground truncate text-xs">{t.project}</span>
              </div>
              <ChevronsUpDownIcon {...kubai} className="ms-auto" />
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
                      <Icon {...kubai} />
                      <span>{title}</span>
                    </SidebarMenuButton>
                    {i === 1 ? <SidebarMenuBadge>12</SidebarMenuBadge> : null}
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
                <AvatarFallback className="rounded-lg">{person.initials}</AvatarFallback>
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
  const t = useCopy()
  const [period, setPeriod] = React.useState("30d")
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
            <SidebarIcon {...kubai} className="pk-rtl-flip" />
          </SidebarTrigger>
          <Separator orientation="vertical" className="me-2 data-vertical:h-4 data-vertical:self-center" />
          <h1 className="text-base font-medium">{t.title}</h1>
        </header>
        <div className="@container/main flex flex-1 flex-col gap-4 p-4 md:gap-6 lg:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented size="sm" value={period} onValueChange={setPeriod} aria-label={t.period}>
              {(["7d", "30d", "90d"] as const).map((k) => (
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
            {t.stats.map((s) => (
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
                  <AreaChart accessibilityLayer data={daily} margin={{ left: 22, right: 22 }}>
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
                    <XAxis
                      dataKey="day"
                      ticks={dailyTicks}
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
                  <BarChart accessibilityLayer data={byModel} layout="vertical" margin={{ left: 0, right: 8 }}>
                    <CartesianGrid horizontal={false} />
                    <YAxis dataKey="model" type="category" tickLine={false} axisLine={false} width={56} />
                    <XAxis type="number" hide />
                    <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
                    <Bar dataKey="tokens" fill="var(--color-tokens)" radius={4} maxBarSize={28} isAnimationActive={false} />
                  </BarChart>
                </ChartContainer>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{t.recent}</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.cols.session}</TableHead>
                    <TableHead>{t.cols.model}</TableHead>
                    <TableHead>{t.cols.status}</TableHead>
                    <TableHead className="text-end">{t.cols.tokens}</TableHead>
                    <TableHead className="text-end">{t.cols.cost}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sessions.map((s, i) => (
                    <TableRow key={t.sessions[i]}>
                      <TableCell>
                        <div className="font-medium">{t.sessions[i]}</div>
                        <div className="text-muted-foreground text-xs">{s.project}</div>
                      </TableCell>
                      <TableCell>{s.model}</TableCell>
                      <TableCell>
                        <StatusBadge status={s.status} />
                      </TableCell>
                      <TableCell className="text-end tabular-nums">{s.tokens}</TableCell>
                      <TableCell className="text-end tabular-nums">{s.cost}</TableCell>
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
