import * as React from "react"
import {
  ActivityIcon,
  BrainIcon,
  CpuIcon,
  GridIcon,
  MessageCircleIcon,
  ServerIcon,
} from "kubai-icons-react"
import { ChevronsUpDownIcon, SidebarIcon } from "kubai-icons-react/line"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import {
  AppShellHeader,
  Avatar,
  AvatarFallback,
  Button,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  MetaLine,
  MetaLineItem,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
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
  StatDescription,
  StatValue,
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
import { NavIcon } from "../site/nav-icon"

import {
  activeSessions,
  models as allModels,
  person,
  projects,
  sessionCost,
  sessionList,
  tokensByModel,
  tokensLabel,
  usagePeriod,
  usd,
  type Lang,
} from "./demo-data"

export const meta: BlockMeta = {
  description: {
    en: "One figure, its chart and where it went",
    zh: "一个主要数字、它的图表和明细",
  },
  category: "dashboard",
  featured: true,
  height: 900,
  replaces: "LobeHub dashboard: ConsoleShell, FilterStrip, ChartGrid",
}

type Period = "7" | "30"

const copy = {
  en: {
    scope: "All projects",
    projectCount: (n: number) => `${n} projects`,
    console: "Console",
    nav: ["Overview", "Chats", "Machines", "Models", "Usage"],
    title: "Usage",
    range: (from: number, to: number) => `June ${from} to ${to}`,
    period: "Period",
    days: (n: number) => `${n} days`,
    model: "Model",
    allModels: "All models",
    more: (share: string, n: number) => `${share} more than the ${n} days before`,
    less: (share: string, n: number) => `${share} less than the ${n} days before`,
    tokens: (n: string) => `${n} tokens`,
    chats: (n: string) => `${n} chats`,
    perChat: (cost: string) => `${cost} per chat`,
    daily: "Cost per day",
    day: (n: number) => `Jun ${n}`,
    byModel: "By model",
    costliest: "Chats that cost the most",
    cols: { model: "Model", chat: "Chat", tokens: "Tokens", cost: "Cost" },
    nothing: (model: string, range: string) => `No chats on ${model}, ${range}`,
    showAll: "Show all models",
  },
  zh: {
    scope: "全部 Project",
    projectCount: (n: number) => `${n} 个 Project`,
    console: "控制台",
    nav: ["概览", "对话", "机器", "模型", "用量"],
    title: "用量",
    range: (from: number, to: number) => `6 月 ${from} 日至 ${to} 日`,
    period: "时间范围",
    days: (n: number) => `${n} 天`,
    model: "模型",
    allModels: "全部模型",
    more: (share: string, n: number) => `比之前 ${n} 天多 ${share}`,
    less: (share: string, n: number) => `比之前 ${n} 天少 ${share}`,
    tokens: (n: string) => `${n} Token`,
    chats: (n: string) => `${n} 个对话`,
    perChat: (cost: string) => `平均每个对话 ${cost}`,
    daily: "每日费用",
    day: (n: number) => `6 月 ${n} 日`,
    byModel: "按模型",
    costliest: "费用最高的对话",
    cols: { model: "模型", chat: "对话", tokens: "Token", cost: "费用" },
    nothing: (model: string, range: string) => `${range}没有使用 ${model} 的对话`,
    showAll: "显示全部模型",
  },
}

function useLang(): Lang {
  return useKitLocale() === "zh" ? "zh" : "en"
}

const navIcons = [GridIcon, MessageCircleIcon, ServerIcon, BrainIcon, ActivityIcon]

const models = [allModels.opus, allModels.sonnet, allModels.haiku, allModels.gpt, allModels.gemini]

/** What the page shows for a period and a model ("all" or a model's id). */
function useUsage(days: 7 | 30, model: string) {
  return React.useMemo(() => {
    const all = usagePeriod(days)
    const month = tokensByModel.reduce((sum, m) => sum + m.tokens, 0)
    const share = all.tokens / 1_000_000 / month
    const byModel = models.flatMap((m) => {
      const used = tokensByModel.find((row) => row.model === m.short)
      return used ? [{ id: m.id, name: m.name, tokens: used.tokens * share * 1_000_000, cost: Math.round(used.cost * share * 100) / 100 }] : []
    })
    const rows = byModel.filter((m) => model === "all" || m.id === model)
    const cost = rows.reduce((sum, m) => sum + m.cost, 0)
    const part = cost / all.cost
    const total = all.daily.reduce((sum, d) => sum + d.input + d.output, 0)
    return {
      from: all.daily[0].day,
      to: all.daily[all.daily.length - 1].day,
      cost,
      change: all.cost / all.previous.cost - 1,
      tokens: rows.reduce((sum, m) => sum + m.tokens, 0),
      chats: Math.round(all.sessions * part),
      daily: all.daily.map((d) => ({ day: d.day, cost: (cost * (d.input + d.output)) / total })),
      byModel: rows,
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
  const [period, setPeriod] = React.useState<Period>("30")
  const [model, setModel] = React.useState("all")
  const count = period === "7" ? 7 : 30
  const usage = useUsage(count, model)
  const range = t.range(usage.from, usage.to)
  const choices = [{ label: t.allModels, value: "all" }, ...models.map((m) => ({ label: m.name, value: m.id }))]
  const chart = { cost: { label: t.cols.cost, color: "var(--chart-1)" } } satisfies ChartConfig

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <AppShellHeader>
          <SidebarTrigger>
            <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
          </SidebarTrigger>
        </AppShellHeader>
        <PageFrame>
          <PageHeader>
            <PageHeaderContent>
              <PageHeaderTitle>{t.title}</PageHeaderTitle>
              <PageHeaderDescription>{range}</PageHeaderDescription>
            </PageHeaderContent>
            <PageHeaderActions>
              <Select items={choices} value={model} onValueChange={(value) => setModel(value ?? "all")}>
                <SelectTrigger aria-label={t.model}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {choices.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Segmented value={period} onValueChange={(value) => setPeriod(value as Period)} aria-label={t.period}>
                <SegmentedItem value="7">{t.days(7)}</SegmentedItem>
                <SegmentedItem value="30">{t.days(30)}</SegmentedItem>
              </Segmented>
            </PageHeaderActions>
          </PageHeader>

          {usage.byModel.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{t.nothing(choices.find((m) => m.value === model)?.label ?? "", range)}</EmptyTitle>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" onClick={() => setModel("all")}>
                  {t.showAll}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="flex flex-col gap-8">
              {/* The figure the page is opened for, in words against before. The rest is a quiet line. */}
              <Stat>
                <StatValue>{usd(usage.cost)}</StatValue>
                {/* Only the total is known for the period before. */}
                {model === "all" ? (
                  <StatDescription className="text-foreground">
                    {(usage.change < 0 ? t.less : t.more)(`${Math.abs(usage.change * 100).toFixed(1)}%`, count)}
                  </StatDescription>
                ) : null}
                <StatDescription>
                  <MetaLine>
                    <MetaLineItem>{t.tokens(tokensLabel(usage.tokens, lang))}</MetaLineItem>
                    <MetaLineItem>{t.chats(usage.chats.toLocaleString("en"))}</MetaLineItem>
                    <MetaLineItem>{t.perChat(usd(usage.cost / usage.chats))}</MetaLineItem>
                  </MetaLine>
                </StatDescription>
              </Stat>

              <Section>
                <SectionHeader>
                  <SectionTitle>{t.daily}</SectionTitle>
                </SectionHeader>
                <SectionContent>
                  <ChartContainer config={chart} className="aspect-auto h-64 w-full">
                    <BarChart accessibilityLayer data={usage.daily}>
                      <CartesianGrid vertical={false} />
                      <XAxis dataKey="day" tickFormatter={t.day} tickLine={false} axisLine={false} minTickGap={24} />
                      <YAxis tickFormatter={(cost: number) => `$${cost}`} tickLine={false} axisLine={false} width={40} />
                      <ChartTooltip
                        content={
                          <ChartTooltipContent
                            labelFormatter={(_, rows) => t.day(rows?.[0]?.payload?.day)}
                            valueFormatter={(cost) => usd(Number(cost))}
                          />
                        }
                      />
                      <Bar dataKey="cost" fill="var(--color-cost)" radius={4} isAnimationActive={false} />
                    </BarChart>
                  </ChartContainer>
                </SectionContent>
              </Section>

              {/* One model alone has nothing to compare. */}
              {model === "all" ? (
                <Section>
                  <SectionHeader>
                    <SectionTitle>{t.byModel}</SectionTitle>
                  </SectionHeader>
                  <SectionContent>
                    <UsageTable
                      first={t.cols.model}
                      rows={usage.byModel.map((m) => ({ key: m.id, title: m.name, tokens: m.tokens, cost: m.cost }))}
                    />
                  </SectionContent>
                </Section>
              ) : null}

              {usage.costliest.length > 0 ? (
                <Section>
                  <SectionHeader>
                    <SectionTitle>{t.costliest}</SectionTitle>
                  </SectionHeader>
                  <SectionContent>
                    <UsageTable
                      first={t.cols.chat}
                      rows={usage.costliest.map((s) => ({
                        key: s.id,
                        title: s.title[lang],
                        tokens: (s.tokensK ?? 0) * 1000,
                        cost: sessionCost(s),
                      }))}
                    />
                  </SectionContent>
                </Section>
              ) : null}
            </div>
          )}
        </PageFrame>
      </SidebarInset>
    </SidebarProvider>
  )
}

function UsageTable({ first, rows }: { first: string; rows: { key: string; title: string; tokens: number; cost: number }[] }) {
  const lang = useLang()
  const t = copy[lang]
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{first}</TableHead>
          <TableHead className="text-end">{t.cols.tokens}</TableHead>
          <TableHead className="text-end">{t.cols.cost}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.key}>
            <TableCell className="whitespace-normal">{row.title}</TableCell>
            <TableCell className="text-end tabular-nums">{tokensLabel(row.tokens, lang)}</TableCell>
            <TableCell className="text-end tabular-nums">{usd(row.cost)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function AppSidebar() {
  const t = copy[useLang()]
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg">
              <Avatar>
                <AvatarFallback>
                  <NavIcon icon={CpuIcon} />
                </AvatarFallback>
              </Avatar>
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
              <Avatar>
                <AvatarFallback />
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
