import * as React from "react"
import {
  ActivityIcon,
  BoxesIcon,
  ChevronsUpDownIcon,
  CpuIcon,
  LayoutDashboardIcon,
  ListFilterIcon,
  MessagesSquareIcon,
  ServerIcon,
  TrendingDownIcon,
  TrendingUpIcon,
} from "lucide-react"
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
  SheetDescription,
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
  StatDescription,
  StatLabel,
  StatValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"

export const meta: BlockMeta = {
  description: {
    en: "A usage console with a sidebar, a filter strip, stat cards, charts and a session table",
    zh: "用量控制台：侧边栏、筛选条、指标卡、图表和会话表",
  },
  category: "dashboard",
  featured: true,
  height: 820,
  replaces: "LobeHub dashboard: ConsoleShell, FilterSidebar, FilterStrip, ChartGrid",
}

const nav = [
  { title: "Overview", icon: LayoutDashboardIcon },
  { title: "Sessions", icon: MessagesSquareIcon, badge: "12" },
  { title: "Machines", icon: ServerIcon },
  { title: "Models", icon: BoxesIcon },
  { title: "Usage", icon: ActivityIcon, active: true },
]

const stats = [
  { label: "Tokens", value: "18.4M", trend: "+12.5%", up: true, note: "Up from 16.4M last period" },
  { label: "Cost", value: "$214.60", trend: "+8.1%", up: true, note: "Most of it on Opus" },
  { label: "Sessions", value: "1,284", trend: "-4.2%", up: false, note: "Fewer, longer sessions" },
  { label: "Approvals waiting", value: "3", queue: "2 new", note: "Oldest waiting 14 min" },
]

// Thirty days of plausible usage: a steady climb with a weekday rhythm (weekends run lighter),
// computed rather than random so the chart is the same on every load.
const daily = Array.from({ length: 30 }, (_, i) => {
  const weekday = Math.cos(((i - 2) / 7) * 2 * Math.PI)
  const input = Math.round(480 + i * 16 + weekday * 70)
  return { day: `Jun ${i + 1}`, input, output: Math.round(input * 0.38 + weekday * 12) }
})
const dailyTicks = ["Jun 1", "Jun 8", "Jun 15", "Jun 22", "Jun 29"]

const dailyConfig = {
  input: { label: "Input", color: "var(--chart-1)" },
  output: { label: "Output", color: "var(--chart-2)" },
} satisfies ChartConfig

const byModel = [
  { model: "Opus", tokens: 8.2 },
  { model: "Sonnet", tokens: 6.1 },
  { model: "Haiku", tokens: 2.6 },
  { model: "GPT-5", tokens: 1.5 },
]

const byModelConfig = {
  tokens: { label: "Tokens (M)", color: "var(--chart-1)" },
} satisfies ChartConfig

const sessions = [
  { title: "Migrate settings forms to Field", project: "penguin-harness", model: "Opus", tokens: "412k", cost: "$9.84", status: "Running" },
  { title: "Fix flaky e2e in session list", project: "penguin-harness", model: "Sonnet", tokens: "188k", cost: "$1.92", status: "Waiting" },
  { title: "Draft release notes for 0.3", project: "docs", model: "Haiku", tokens: "54k", cost: "$0.11", status: "Done" },
  { title: "Audit theme-pack importer", project: "theme-pack", model: "Opus", tokens: "306k", cost: "$7.25", status: "Done" },
  { title: "Bump Base UI to 1.6", project: "penguin-harness", model: "Sonnet", tokens: "97k", cost: "$0.98", status: "Failed" },
]

const models = [
  { label: "All models", value: "all" },
  { label: "Opus", value: "opus" },
  { label: "Sonnet", value: "sonnet" },
  { label: "Haiku", value: "haiku" },
]

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "Running"
      ? "bg-info/12 text-[color-mix(in_oklab,var(--info),var(--foreground)_30%)]"
      : status === "Waiting"
        ? "bg-warning/12 text-[color-mix(in_oklab,var(--warning),var(--foreground)_30%)]"
        : status === "Failed"
          ? "bg-destructive/12 text-[color-mix(in_oklab,var(--destructive),var(--foreground)_30%)]"
          : ""
  return (
    <Badge variant={status === "Done" ? "outline" : "secondary"} className={tone}>
      {status}
    </Badge>
  )
}

function FiltersSheet() {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="outline" size="sm" />}>
        <ListFilterIcon />
        Filters
      </SheetTrigger>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>Narrow the usage to the work you care about.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-6 overflow-y-auto px-4">
          <FieldSet>
            <FieldLegend variant="label">Machines</FieldLegend>
            <FieldGroup className="gap-3">
              {["This Mac", "build-box-02", "gpu-runner"].map((m, i) => (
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
            <FieldLegend variant="label">Status</FieldLegend>
            <FieldGroup className="gap-3">
              {["Running", "Waiting", "Done", "Failed"].map((s, i) => (
                <Field key={s} orientation="horizontal">
                  <Checkbox id={`status-${i}`} defaultChecked />
                  <FieldLabel htmlFor={`status-${i}`} className="font-normal">
                    {s}
                  </FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
        </div>
        <SheetFooter>
          <Button>Apply filters</Button>
          <Button variant="outline">Reset</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

function AppSidebar() {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg">
              <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                <CpuIcon className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">penguin-harness</span>
                <span className="text-muted-foreground truncate text-xs">Project</span>
              </div>
              <ChevronsUpDownIcon className="ml-auto" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Console</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {nav.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton isActive={item.active} tooltip={item.title}>
                    <item.icon />
                    <span>{item.title}</span>
                  </SidebarMenuButton>
                  {item.badge ? <SidebarMenuBadge>{item.badge}</SidebarMenuBadge> : null}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg">
              <Avatar className="size-8 rounded-lg">
                <AvatarFallback className="rounded-lg">ML</AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">Mia Lin</span>
                <span className="text-muted-foreground truncate text-xs">mia@example.com</span>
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
  const [period, setPeriod] = React.useState("30d")
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-center" />
          <h1 className="text-base font-medium">Usage</h1>
        </header>
        <div className="flex flex-1 flex-col gap-4 p-4 md:gap-6 md:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented size="sm" value={period} onValueChange={setPeriod} aria-label="Period">
              <SegmentedItem value="7d">7 days</SegmentedItem>
              <SegmentedItem value="30d">30 days</SegmentedItem>
              <SegmentedItem value="90d">90 days</SegmentedItem>
            </Segmented>
            <Select items={models} defaultValue="all">
              <SelectTrigger size="sm" className="w-36" aria-label="Model">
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
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            {stats.map((s) => (
              <Stat key={s.label} variant="outline">
                <StatLabel>{s.label}</StatLabel>
                <StatValue className="tabular-nums">{s.value}</StatValue>
                <StatDescription className="flex flex-wrap items-center gap-x-1.5">
                  {/* A queue is not a trend: new approvals get a warning badge, not a rising arrow. */}
                  {"queue" in s ? (
                    <Badge variant="warning">{s.queue}</Badge>
                  ) : (
                    <>
                      {s.up ? <TrendingUpIcon className="size-3.5 shrink-0" /> : <TrendingDownIcon className="size-3.5 shrink-0" />}
                      <span className="text-foreground font-medium whitespace-nowrap">{s.trend}</span>
                    </>
                  )}
                  <span>{s.note}</span>
                </StatDescription>
              </Stat>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Tokens per day</CardTitle>
                <CardDescription>Input and output, last 30 days</CardDescription>
              </CardHeader>
              <CardContent>
                <ChartContainer config={dailyConfig} className="aspect-auto h-60 w-full">
                  <AreaChart accessibilityLayer data={daily} margin={{ left: 14, right: 14 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="day" ticks={dailyTicks} interval={0} tickLine={false} axisLine={false} tickMargin={8} />
                    <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="line" />} />
                    <Area dataKey="output" type="natural" stackId="a" fill="var(--color-output)" fillOpacity={0.35} stroke="var(--color-output)" isAnimationActive={false} />
                    <Area dataKey="input" type="natural" stackId="a" fill="var(--color-input)" fillOpacity={0.35} stroke="var(--color-input)" isAnimationActive={false} />
                    <ChartLegend content={<ChartLegendContent />} />
                  </AreaChart>
                </ChartContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>By model</CardTitle>
                <CardDescription>Millions of tokens</CardDescription>
              </CardHeader>
              <CardContent>
                <ChartContainer config={byModelConfig} className="aspect-auto h-60 w-full">
                  <BarChart accessibilityLayer data={byModel} layout="vertical" margin={{ left: 0, right: 8 }}>
                    <CartesianGrid horizontal={false} />
                    <YAxis dataKey="model" type="category" tickLine={false} axisLine={false} width={56} />
                    <XAxis type="number" hide />
                    <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
                    <Bar dataKey="tokens" fill="var(--color-tokens)" radius={4} isAnimationActive={false} />
                  </BarChart>
                </ChartContainer>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Recent sessions</CardTitle>
              <CardDescription>The sessions that used the most this period</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Session</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Tokens</TableHead>
                    <TableHead className="text-right">Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sessions.map((s) => (
                    <TableRow key={s.title}>
                      <TableCell>
                        <div className="font-medium">{s.title}</div>
                        <div className="text-muted-foreground text-xs">{s.project}</div>
                      </TableCell>
                      <TableCell>{s.model}</TableCell>
                      <TableCell>
                        <StatusBadge status={s.status} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{s.tokens}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.cost}</TableCell>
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
