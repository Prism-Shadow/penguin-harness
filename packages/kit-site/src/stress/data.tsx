import * as React from "react"
import { ChevronRightIcon, CpuIcon, MoreHorizontalIcon, ServerIcon } from "lucide-react"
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
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@prismshadow/penguin-kit"

import { useScrollFocusable } from "../site/scroll-focus"
import { Section, type StressMeta, StressPage, useFormat, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Cards, items and tables", zh: "卡片、列表项与表格" },
  covers: ["card", "item", "table"],
}

const LONG_MACHINE = "gpu-runner-eu-central-1-spot-instance-7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b4"
const EMAIL = "bartholomew.fitzgerald@northwind-industries-holdings.example.com"
const HASH = "7f3a9c2b8e1d4f60a5b9c3e7d2f1a8b47f3a9c2b"

type State = "running" | "waiting" | "done" | "failed"
interface Row {
  title: string
  model: string
  machine: string
  state: State
  tokens: number
  cost: number
}
interface Machine {
  name: string
  meta: string
  online: boolean
}

const normal = {
  en: {
    sections: { cards: "Cards", items: "Items", table: "Table", empty: "Table with no rows" },
    usage: { title: "Model usage", description: "This week, all sessions.", total: 1840000, unit: "tokens", action: "Details", footer: "Resets Monday at 00:00." },
    approval: {
      title: "Run a shell command?",
      description: "The agent wants to run this in penguin-harness.",
      command: "pnpm --filter @prismshadow/penguin-kit test -- --update",
      deny: "Deny",
      allow: "Allow once",
    },
    small: { title: "build-box-02", description: "Ubuntu 26.04 · SSH" },
    states: { running: "Running", waiting: "Waiting", done: "Done", failed: "Failed" } as Record<State, string>,
    machinesTitle: "Machines",
    machines: [
      { name: "This Mac", meta: "macOS 27, 12 cores", online: true },
      { name: "build-box-02", meta: "Ubuntu 26.04 over SSH", online: true },
      { name: "gpu-runner", meta: "Last seen 2 days ago", online: false },
    ] as Machine[],
    online: "Online",
    offline: "Offline",
    columns: ["Session", "Model", "Machine", "Status", "Tokens", "Cost"],
    rows: [
      { title: "Migrate settings forms to Field", model: "Opus 5.5", machine: "This Mac", state: "running", tokens: 48210, cost: 1.92 },
      { title: "Fix flaky e2e in session list", model: "Sonnet 5.5", machine: "build-box-02", state: "waiting", tokens: 12880, cost: 0.31 },
      { title: "Draft release notes for 0.3", model: "Haiku 5.5", machine: "This Mac", state: "done", tokens: 3120, cost: 0.02 },
      { title: "Audit theme-pack importer", model: "Opus 5.5", machine: "gpu-runner", state: "failed", tokens: 220400, cost: 8.81 },
    ] as Row[],
    total: "Total",
    caption: "Sessions from the last 7 days.",
    emptyRows: "No sessions in the last 7 days.",
    actions: "Actions",
  },
  zh: {
    sections: { cards: "卡片", items: "列表项", table: "表格", empty: "没有数据的表格" },
    usage: { title: "模型用量", description: "本周，所有会话。", total: 1840000, unit: "Token", action: "详情", footer: "每周一 00:00 重置。" },
    approval: {
      title: "运行 Shell 命令？",
      description: "智能体想在 penguin-harness 中运行这条命令。",
      command: "pnpm --filter @prismshadow/penguin-kit test -- --update",
      deny: "拒绝",
      allow: "允许一次",
    },
    small: { title: "build-box-02", description: "Ubuntu 26.04，SSH" },
    states: { running: "运行中", waiting: "等待中", done: "已完成", failed: "失败" } as Record<State, string>,
    machinesTitle: "机器",
    machines: [
      { name: "这台 Mac", meta: "macOS 27，12 核", online: true },
      { name: "build-box-02", meta: "Ubuntu 26.04，通过 SSH", online: true },
      { name: "gpu-runner", meta: "2 天前在线", online: false },
    ] as Machine[],
    online: "在线",
    offline: "离线",
    columns: ["会话", "模型", "机器", "状态", "Token", "费用"],
    rows: [
      { title: "把设置表单迁移到 Field", model: "Opus 5.5", machine: "这台 Mac", state: "running", tokens: 48210, cost: 1.92 },
      { title: "修复会话列表中不稳定的 e2e 测试", model: "Sonnet 5.5", machine: "build-box-02", state: "waiting", tokens: 12880, cost: 0.31 },
      { title: "起草 0.3 版发布说明", model: "Haiku 5.5", machine: "这台 Mac", state: "done", tokens: 3120, cost: 0.02 },
      { title: "审查 theme-pack 导入器", model: "Opus 5.5", machine: "gpu-runner", state: "failed", tokens: 220400, cost: 8.81 },
    ] as Row[],
    total: "合计",
    caption: "最近 7 天的会话。",
    emptyRows: "最近 7 天没有会话。",
    actions: "操作",
  },
}

type Copy = (typeof normal)["en"]

const worst: Record<"en" | "zh", Copy> = {
  en: {
    ...normal.en,
    usage: { title: "Model usage across every workspace in Northwind Industries Holdings", description: "", total: 1234567890123, unit: "tokens", action: "See the full breakdown", footer: "" },
    approval: {
      title: `Run a shell command on ${LONG_MACHINE}?`,
      description: `Requested by ${EMAIL}.`,
      command: `cd /Users/aleksandra.wisniewska-kowalczyk/Developer/northwind-industries-holdings/monorepo && git reset --hard ${HASH} && pnpm install --frozen-lockfile`,
      deny: "No",
      allow: "Allow once and don't ask again for this command",
    },
    small: { title: LONG_MACHINE, description: "" },
    machinesTitle: "M",
    machines: [
      { name: LONG_MACHINE, meta: `Owned by ${EMAIL}`, online: true },
      { name: "M", meta: "", online: false },
      { name: "🐧 Aleksandra's MacBook Pro (16-inch, 2026) 企鹅", meta: "macOS 27, 1,234,567 sessions", online: true },
    ],
    rows: [
      { title: `Refactor every settings form in packages/web to use the new Field component on ${LONG_MACHINE}`, model: "claude-opus-5-5-20261201-preview-extended-thinking", machine: LONG_MACHINE, state: "waiting", tokens: 1234567890, cost: 1234567.89 },
      { title: "X", model: "O", machine: "M", state: "done", tokens: 0, cost: 0 },
      { title: "🐧🐧🐧 Ship it 发布", model: "Opus 5.5", machine: EMAIL, state: "failed", tokens: 1, cost: 0.001 },
    ],
    caption: "",
  },
  zh: {
    ...normal.zh,
    usage: { title: "Northwind Industries Holdings 所有工作区的模型用量", description: "", total: 1234567890123, unit: "Token", action: "查看完整明细", footer: "" },
    approval: {
      title: `在 ${LONG_MACHINE} 上运行 Shell 命令？`,
      description: `由 ${EMAIL} 发起。`,
      command: `cd /Users/aleksandra.wisniewska-kowalczyk/Developer/northwind-industries-holdings/monorepo && git reset --hard ${HASH} && pnpm install --frozen-lockfile`,
      deny: "否",
      allow: "允许一次，此命令以后不再询问",
    },
    small: { title: LONG_MACHINE, description: "" },
    machinesTitle: "机",
    machines: [
      { name: LONG_MACHINE, meta: `所有者：${EMAIL}`, online: true },
      { name: "机", meta: "", online: false },
      { name: "🐧 欧阳娜娜的 MacBook Pro（16 英寸，2026）", meta: "macOS 27，1,234,567 个会话", online: true },
    ],
    rows: [
      { title: `在 ${LONG_MACHINE} 上把 packages/web 里的所有设置表单改成新的 Field 组件`, model: "claude-opus-5-5-20261201-preview-extended-thinking", machine: LONG_MACHINE, state: "waiting", tokens: 1234567890, cost: 1234567.89 },
      { title: "叉", model: "O", machine: "机", state: "done", tokens: 0, cost: 0 },
      { title: "🐧🐧🐧 发布吧 Ship it", model: "Opus 5.5", machine: EMAIL, state: "failed", tokens: 1, cost: 0.001 },
    ],
    caption: "",
  },
}

const stateVariant: Record<State, "info" | "warning" | "success" | "destructive"> = {
  running: "info",
  waiting: "warning",
  done: "success",
  failed: "destructive",
}

export default function DataStress() {
  const preRef = useScrollFocusable<HTMLPreElement>()
  const { pick, lang } = useStress()
  const c = pick(normal, worst)
  const fmt = useFormat()
  const money = (n: number) =>
    new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n)
  const totalTokens = c.rows.reduce((s, r) => s + r.tokens, 0)
  const totalCost = c.rows.reduce((s, r) => s + r.cost, 0)
  return (
    <StressPage name="data" meta={meta}>
      <Section id="cards" title={c.sections.cards}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>{c.usage.title}</CardTitle>
              {c.usage.description ? <CardDescription>{c.usage.description}</CardDescription> : null}
              <CardAction>
                <Button variant="link" size="sm">
                  {c.usage.action}
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-heading text-3xl font-semibold tabular-nums">{fmt(c.usage.total)}</span>
                <span className="text-muted-foreground text-sm">{c.usage.unit}</span>
              </div>
            </CardContent>
            {c.usage.footer ? <CardFooter className="text-muted-foreground text-sm">{c.usage.footer}</CardFooter> : null}
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{c.approval.title}</CardTitle>
              <CardDescription>{c.approval.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <pre ref={preRef} className="bg-muted overflow-x-auto rounded-md p-3 font-mono text-xs">{c.approval.command}</pre>
            </CardContent>
            <CardFooter className="justify-end gap-2">
              <Button variant="outline" size="sm">
                {c.approval.deny}
              </Button>
              <Button size="sm">{c.approval.allow}</Button>
            </CardFooter>
          </Card>
          <Card size="sm">
            <CardHeader>
              <CardTitle>{c.small.title}</CardTitle>
              {c.small.description ? <CardDescription>{c.small.description}</CardDescription> : null}
              <CardAction>
                <Badge variant="success">{c.online}</Badge>
              </CardAction>
            </CardHeader>
          </Card>
        </div>
      </Section>

      <Section id="items" title={c.sections.items}>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <ItemGroup className="self-start rounded-xl border">
            {c.machines.map((m, i) => (
              <React.Fragment key={i}>
                {i ? <ItemSeparator /> : null}
                <Item>
                  <ItemMedia variant="icon">{i === 0 ? <CpuIcon /> : <ServerIcon />}</ItemMedia>
                  <ItemContent>
                    <ItemTitle>{m.name}</ItemTitle>
                    {m.meta ? <ItemDescription>{m.meta}</ItemDescription> : null}
                  </ItemContent>
                  <ItemActions>
                    <Badge variant={m.online ? "success" : "secondary"}>{m.online ? c.online : c.offline}</Badge>
                    <Button variant="ghost" size="icon-sm" aria-label={c.actions}>
                      <MoreHorizontalIcon />
                    </Button>
                  </ItemActions>
                </Item>
              </React.Fragment>
            ))}
          </ItemGroup>
          <div className="flex flex-col gap-3">
            {c.rows.slice(0, 3).map((r, i) => (
              <Item key={i} variant={i === 1 ? "muted" : "outline"} size={i === 2 ? "sm" : "default"} render={<a href="#" />}>
                <ItemContent>
                  <ItemTitle>{r.title}</ItemTitle>
                  <ItemDescription>
                    {r.model}
                    {lang === "zh" ? "，" : ", "}
                    {r.machine}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Badge variant={stateVariant[r.state]}>{c.states[r.state]}</Badge>
                  <ChevronRightIcon className="size-4" />
                </ItemActions>
              </Item>
            ))}
          </div>
        </div>
      </Section>

      <Section id="table" title={c.sections.table}>
        <Table>
          {c.caption ? <TableCaption>{c.caption}</TableCaption> : null}
          <TableHeader>
            <TableRow>
              {c.columns.map((col, i) => (
                <TableHead key={col} className={i >= 4 ? "text-right" : undefined}>
                  {col}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {c.rows.map((r, i) => (
              <TableRow key={i} data-state={i === 1 ? "selected" : undefined}>
                {/* Cells stay on one line (shadcn); free text wraps, identifiers truncate with a title. */}
                <TableCell className="min-w-56 font-medium whitespace-normal [overflow-wrap:anywhere]">{r.title}</TableCell>
                <TableCell className="max-w-48 truncate" title={r.model}>
                  {r.model}
                </TableCell>
                <TableCell className="max-w-48 truncate" title={r.machine}>
                  {r.machine}
                </TableCell>
                <TableCell>
                  <Badge variant={stateVariant[r.state]}>{c.states[r.state]}</Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums">{fmt(r.tokens)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(r.cost)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={4}>{c.total}</TableCell>
              <TableCell className="text-right tabular-nums">{fmt(totalTokens)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(totalCost)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </Section>

      <Section id="table-empty" title={c.sections.empty}>
        <Table>
          <TableHeader>
            <TableRow>
              {c.columns.map((col, i) => (
                <TableHead key={col} className={i >= 4 ? "text-right" : undefined}>
                  {col}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell colSpan={c.columns.length} className="text-muted-foreground h-24 text-center">
                {c.emptyRows}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Section>
    </StressPage>
  )
}
