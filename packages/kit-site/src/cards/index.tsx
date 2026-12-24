/**
 * The home page's card wall. Like ui.shadcn.com's, it is built only from kit components, but its
 * subject is ours: sessions, tool approvals, models, machines. It doubles as the design-language
 * specimen the review loop screenshots, so every card has Chinese and worst-case content.
 */
import * as React from "react"
import {
  ArrowUpIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  CpuIcon,
  PaperclipIcon,
  PlayIcon,
  SearchIcon,
  ServerIcon,
  SquareIcon,
  TerminalIcon,
  TrendingDownIcon,
  TrendingUpIcon,
  XIcon,
} from "lucide-react"
// The Workspace card is PenguinHarness's own sidebar: Kubai icons through NavIcon, destinations in colour and controls in line.
import {
  BrainIcon as KubaiBrainIcon,
  LayoutDashboardIcon as KubaiLayoutDashboardIcon,
  MessageCircleIcon as KubaiMessageCircleIcon,
  ServerIcon as KubaiServerIcon,
  SettingsIcon as KubaiSettingsIcon,
} from "kubai-icons-react"
import { NavIcon } from "../site/nav-icon"
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts"
import {
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  Checkbox,
  DiffStat,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupTextarea,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Kbd,
  KbdGroup,
  Label,
  Progress,
  ProgressLabel,
  ProgressValue,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  StatusIcon,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
  UsageBar,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

import { usePrefs } from "../site/prefs"
import { content } from "./content"

const sessionStatus = { running: "running", waiting: "pending", done: "success", failed: "error" } as const

function Sessions() {
  const c = useContent()
  const [tab, setTab] = React.useState<"active" | "all">("active")
  return (
    <Card data-card="sessions">
      <CardHeader>
        <CardTitle>{c.sessions.title}</CardTitle>
        <CardAction>
          <Tabs value={tab} onValueChange={(v) => setTab(v as "active" | "all")}>
            <TabsList>
              <TabsTrigger value="active">{c.sessions.active}</TabsTrigger>
              <TabsTrigger value="all">{c.sessions.all}</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ItemGroup className="gap-1">
          {c.sessions.items[tab].map((s) => (
            <Item key={s.title} size="sm" className="px-2">
              <ItemMedia variant="icon">
                <StatusIcon status={sessionStatus[s.state]} aria-label={c.sessions.states[s.state]} />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="w-full">
                  <span className="truncate" title={s.title}>
                    {s.title}
                  </span>
                </ItemTitle>
                <ItemDescription className="truncate" title={s.meta}>
                  {s.meta}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <span className="text-muted-foreground text-xs tabular-nums">{s.time}</span>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      </CardContent>
    </Card>
  )
}

/** Copy with its paths and commands (between backticks) set in the code face (DESIGN.md §Typography). */
function withCode(text: string) {
  return text.split("`").map((part, i) =>
    i % 2 ? (
      <code key={i} className="text-foreground font-mono text-[0.92em]">
        {part}
      </code>
    ) : (
      part
    )
  )
}

function Approval() {
  const c = useContent()
  return (
    <Card data-card="approval">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TerminalIcon className="text-warning size-4" />
          {c.approval.title}
        </CardTitle>
        <CardDescription>{c.approval.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {/* The whole command wraps: a person approves what they can read, the trailing flags included. */}
        <pre className="bg-code text-code-foreground rounded-md border px-3 py-2.5 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap wrap-anywhere">
          <code>{c.approval.command}</code>
        </pre>
        <p className="text-muted-foreground text-sm">{withCode(c.approval.reason)}</p>
      </CardContent>
      <CardFooter className="gap-2">
        <Button variant="outline" className="flex-1">
          <XIcon />
          {c.approval.deny}
        </Button>
        <Button className="flex-1">
          <CheckIcon />
          {c.approval.allow}
        </Button>
      </CardFooter>
    </Card>
  )
}

function Usage() {
  const c = useContent()
  return (
    <Card data-card="usage">
      <CardHeader>
        <CardTitle>{c.usage.title}</CardTitle>
        <CardDescription>{c.usage.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex items-baseline gap-2">
          <span className="font-heading text-3xl font-semibold">{c.usage.total}</span>
          <span className="text-muted-foreground text-sm">{c.usage.totalLabel}</span>
        </div>
        {c.usage.bars.map((b) => (
          <Progress key={b.label} value={b.value}>
            <ProgressLabel>{b.label}</ProgressLabel>
            <ProgressValue />
          </Progress>
        ))}
      </CardContent>
    </Card>
  )
}

function Composer() {
  const c = useContent()
  const models = c.composer.models.map((m) => ({ label: m, value: m }))
  return (
    <Card data-card="composer">
      <CardHeader>
        <CardTitle>{c.composer.title}</CardTitle>
        <CardDescription>{c.composer.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <InputGroup>
          <InputGroupTextarea placeholder={c.composer.placeholder} className="min-h-20" />
          <InputGroupAddon align="block-end">
            <InputGroupButton variant="ghost" size="icon-sm" aria-label={c.composer.attach}>
              <PaperclipIcon />
            </InputGroupButton>
            <Select items={models} defaultValue={models[0]?.value}>
              <SelectTrigger
                size="sm"
                aria-label={c.composer.model}
                className="border-0 bg-transparent shadow-none"
              >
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
            <InputGroupButton variant="default" size="icon-sm" className="ml-auto" aria-label={c.composer.send}>
              <ArrowUpIcon />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        <p className="text-muted-foreground mt-2 text-xs">
          <Kbd>⏎</Kbd> {c.composer.hintSend} · <KbdGroup><Kbd>⇧</Kbd><Kbd>⏎</Kbd></KbdGroup> {c.composer.hintNewline}
        </p>
      </CardContent>
    </Card>
  )
}

function Machines() {
  const c = useContent()
  const offline = c.machines.items.filter((m) => !m.online).length
  return (
    <Card data-card="machines">
      <CardHeader>
        <CardTitle>{c.machines.title}</CardTitle>
        <CardDescription>
          {offline ? c.machines.offline.replace("{n}", String(offline)) : c.machines.allOnline}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ItemGroup className="gap-1">
          {c.machines.items.map((m) => (
            <Item key={m.name} size="sm" className="px-2">
              <ItemMedia variant="icon">{m.local ? <CpuIcon /> : <ServerIcon />}</ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="w-full">
                  <span className="truncate" title={m.name}>
                    {m.name}
                  </span>
                </ItemTitle>
                <ItemDescription className="truncate" title={m.meta}>
                  {m.meta}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Badge variant={m.online ? "secondary" : "outline"}>
                  {m.online ? <span aria-hidden className="bg-success size-1.5 rounded-full" /> : null}
                  {m.status}
                </Badge>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      </CardContent>
    </Card>
  )
}

function Permissions() {
  const c = useContent()
  return (
    <Card data-card="permissions">
      <CardHeader>
        <CardTitle>{c.permissions.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup className="gap-4">
          {c.permissions.items.map((p, i) => (
            <Field key={p.label} orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor={`perm-${i}`}>{p.label}</FieldLabel>
                {p.description ? <FieldDescription>{p.description}</FieldDescription> : null}
              </FieldContent>
              <Switch id={`perm-${i}`} defaultChecked={p.on} />
            </Field>
          ))}
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

/** A handful of bare controls, like the first card of ui.shadcn.com's wall. */
function Controls() {
  const c = useContent().controls
  return (
    <Card data-card="controls">
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Button>
            <PlayIcon data-icon="inline-start" />
            {c.run}
          </Button>
          <Button variant="secondary">
            <SquareIcon data-icon="inline-start" />
            {c.stop}
          </Button>
          <Button variant="outline">{c.plan}</Button>
        </div>
        <InputGroup>
          <InputGroupInput placeholder={c.search} aria-label={c.search} />
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
        </InputGroup>
        <Textarea placeholder={c.note} aria-label={c.note} className="min-h-16" />
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{c.badge}</Badge>
          <Badge variant="secondary">{c.badgeAlt}</Badge>
          <Checkbox defaultChecked aria-label={c.review} className="ml-auto" />
          <Switch defaultChecked aria-label={c.review} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup variant="outline" defaultValue={["plan"]} aria-label={c.sessionMenu}>
            <ToggleGroupItem value="plan">{c.plan}</ToggleGroupItem>
            <ToggleGroupItem value="run">{c.run}</ToggleGroupItem>
          </ToggleGroup>
          <Button variant="ghost">
            {c.review}
            <ChevronDownIcon data-icon="inline-end" />
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Workspace() {
  const c = useContent().workspace
  const icons = [KubaiMessageCircleIcon, KubaiLayoutDashboardIcon, KubaiServerIcon, KubaiBrainIcon, KubaiSettingsIcon]
  return (
    <Card data-card="workspace">
      <CardHeader>
        <CardTitle className="text-muted-foreground text-sm font-normal">{c.title}</CardTitle>
      </CardHeader>
      <CardContent>
        {/* The rows' fill bleeds 8px past the card's text edge, so icons and labels stay on it. */}
        <ItemGroup className="-mx-2 w-auto gap-0.5">
          {c.items.map((label, i) => {
            const Icon = icons[i]
            return (
              <Item key={label} size="xs" className={i === 0 ? "bg-accent px-2" : "px-2"} render={<a href="#" onClick={(e) => e.preventDefault()} />}>
                <ItemMedia variant="icon">
                  <NavIcon icon={Icon} />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{label}</ItemTitle>
                </ItemContent>
              </Item>
            )
          })}
        </ItemGroup>
      </CardContent>
    </Card>
  )
}

function Activity() {
  const c = useContent().activity
  const config = { sessions: { label: c.series, color: "var(--chart-1)" } } satisfies ChartConfig
  return (
    <Card data-card="activity">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="aspect-auto h-40 w-full">
          <BarChart accessibilityLayer data={c.data}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} />
            <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
            <Bar isAnimationActive={false} dataKey="sessions" fill="var(--color-sessions)" radius={6} />
          </BarChart>
        </ChartContainer>
      </CardContent>
      <CardFooter className="gap-2 text-sm font-medium">
        {c.trendText(c.up, c.change)}
        {c.up ? <TrendingUpIcon className="size-4" /> : <TrendingDownIcon className="size-4" />}
      </CardFooter>
    </Card>
  )
}

function Changes() {
  const c = useContent().changes
  return (
    <Card data-card="changes">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ItemGroup className="gap-1">
          {c.items.map((f) => {
            const name = f.path.split("/").pop() ?? f.path
            const dir = f.path.slice(0, f.path.length - name.length - 1)
            return (
              <Item key={f.path} size="xs" className="px-0">
                <ItemContent className="min-w-0">
                  <ItemTitle className="w-full font-mono text-[13px]">
                    <span className="truncate" title={f.path}>
                      {name}
                    </span>
                  </ItemTitle>
                  <ItemDescription className="truncate font-mono text-xs" title={dir}>
                    {dir}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <DiffStat added={f.added} removed={f.removed} />
                </ItemActions>
              </Item>
            )
          })}
        </ItemGroup>
      </CardContent>
      <CardFooter className="gap-2">
        <Button variant="outline" className="flex-1">
          {c.review}
        </Button>
        <Button className="flex-1">{c.commit}</Button>
      </CardFooter>
    </Card>
  )
}

function NewAgent() {
  const c = useContent().agent
  const models = useContent().composer.models.map((m) => ({ label: m, value: m }))
  return (
    <Card data-card="agent">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="agent-name">{c.name}</FieldLabel>
            <Input id="agent-name" placeholder={c.namePlaceholder} />
          </Field>
          <Field>
            <Label id="agent-model-label">{c.model}</Label>
            <Select items={models} defaultValue={models[1]?.value}>
              <SelectTrigger aria-labelledby="agent-model-label" className="w-full">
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
          </Field>
          <Field>
            <FieldLabel htmlFor="agent-instructions">{c.instructions}</FieldLabel>
            <Textarea id="agent-instructions" placeholder={c.instructionsPlaceholder} className="min-h-20" />
          </Field>
          <div className="flex flex-col gap-2">
            <Button>{c.create}</Button>
            <Button variant="outline">{c.cancel}</Button>
          </div>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

function Budget() {
  const c = useContent().budget
  const largest = Math.max(...c.projects.map((p) => p.parts.reduce((a, b) => a + b, 0)))
  return (
    <Card data-card="budget">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {/* The legend names the segments every bar is split into, in the bars' own colors. */}
        <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-hidden>
          {c.agents.map((a, i) => (
            <li key={a} className="flex items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-[2px]" style={{ background: `var(--chart-${i + 1})` }} />
              {a}
            </li>
          ))}
        </ul>
        <ul className="flex flex-col gap-3">
          {c.projects.map((p) => {
            const total = p.parts.reduce((a, b) => a + b, 0)
            return (
              <li key={p.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
                <span className="truncate text-sm" title={p.name}>
                  {p.name}
                </span>
                <span className="text-muted-foreground text-sm tabular-nums">{"$" + total.toFixed(2)}</span>
                <UsageBar
                  size="sm"
                  max={largest}
                  label={p.name}
                  className="col-span-2"
                  items={p.parts.map((value, i) => ({ key: c.agents[i], label: c.agents[i], value, display: "$" + value.toFixed(2) }))}
                />
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}

function useContent() {
  const { lang, worst } = usePrefs()
  return content(lang, worst)
}

/**
 * ui.shadcn.com's wall: four columns of cards from xl (two from md, one on a phone), 20px card
 * padding on 24px corners, and the wall fading out at its foot instead of ending on a ragged edge.
 */
export function HomeCards() {
  const column = "flex min-w-0 flex-col gap-6"
  return (
    <div
      className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4 [&_[data-slot=card]]:rounded-[24px] [&_[data-slot=card]:not([data-size=sm])]:[--card-spacing:--spacing(5)]"
      data-cards
    >
      <div className={column}>
        <Controls />
        <Workspace />
        <Machines />
      </div>
      <div className={column}>
        <Activity />
        <Usage />
        <Budget />
      </div>
      <div className={column}>
        <NewAgent />
        <Approval />
        <Composer />
      </div>
      <div className={column}>
        <Sessions />
        <Changes />
        <Permissions />
      </div>
    </div>
  )
}
