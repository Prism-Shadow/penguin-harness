import * as React from "react"
import { FileCodeIcon, ShieldCheckIcon, SmartphoneIcon } from "lucide-react"

import {
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Kbd,
  Progress,
  Stat,
  StatLabel,
  StatUnit,
  StatValue,
  Status,
  StatusDot,
  cn,
  useKitLocale,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "A landing bento grid: five cells of different sizes, each a claim with a small working picture of it drawn from kit parts.",
    zh: "落地页便当格：五个大小不一的格子，每格一句卖点，配一张用组件拼出的小示意。",
  },
  category: "landing",
  height: 900,
  replaces: "LobeHub awesome bento and feature cards",
} as const

const copy = {
  en: {
    heading: "Everything an agent run needs, on one screen",
    lead: "Built for people who keep their agents open all day beside their editor.",
    approve: { title: "Approve from anywhere", text: "A command waits for you on your desk and on your phone. Allow it once, always, or never." },
    command: "git push origin fix/session-list",
    allow: "Allow once",
    deny: "Deny",
    machines: { title: "Every machine in one list", text: "Laptops, build boxes and GPU runners report in the same way." },
    hosts: [
      { name: "MacBook Pro", status: "running" as const, note: "2 sessions" },
      { name: "build-box-02", status: "running" as const, note: "1 session" },
      { name: "gpu-runner", status: "stopped" as const, note: "Offline" },
    ],
    spend: { title: "Spend you can see", text: "Tokens and cost per session, with a budget that stops a run before it surprises you." },
    budget: "This week",
    of: "of $50",
    review: { title: "Review before you merge", text: "Every file an agent touched, with its diff." },
    keys: { title: "Keyboard first", text: "Every action has a key. Press it, don't hunt for it." },
    shortcuts: [
      { label: "Command palette", keys: ["⌘", "K"] },
      { label: "Allow once", keys: ["⌘", "↵"] },
      { label: "New session", keys: ["⌘", "N"] },
    ],
  },
  zh: {
    heading: "一次智能体运行需要的一切，都在一屏里",
    lead: "为整天把智能体开在编辑器旁边的人而做。",
    approve: { title: "随时随地审批", text: "一条命令在等你，电脑上和手机上都能处理。允许一次、始终允许，或拒绝。" },
    command: "git push origin fix/session-list",
    allow: "允许一次",
    deny: "拒绝",
    machines: { title: "所有机器，一张列表", text: "笔记本、构建机和 GPU 机器用同一种方式汇报状态。" },
    hosts: [
      { name: "MacBook Pro", status: "running" as const, note: "2 个会话" },
      { name: "build-box-02", status: "running" as const, note: "1 个会话" },
      { name: "gpu-runner", status: "stopped" as const, note: "离线" },
    ],
    spend: { title: "花费一目了然", text: "每个会话的 token 和费用，预算会在超支之前停下运行。" },
    budget: "本周",
    of: "/ $50",
    review: { title: "合并前先审阅", text: "智能体动过的每个文件，连同它的差异。" },
    keys: { title: "键盘优先", text: "每个操作都有快捷键，按下即可，不必四处找。" },
    shortcuts: [
      { label: "命令面板", keys: ["⌘", "K"] },
      { label: "允许一次", keys: ["⌘", "↵"] },
      { label: "新建会话", keys: ["⌘", "N"] },
    ],
  },
}

const files = [
  { path: "packages/web/src/session-list.tsx", add: 24, del: 9 },
  { path: "packages/web/test/session-list.spec.ts", add: 12, del: 3 },
  { path: "packages/kit/src/components/sidebar.tsx", add: 2, del: 1 },
]

function Cell({ title, text, className, children }: { title: string; text: string; className?: string; children: React.ReactNode }) {
  return (
    <Card className={cn("gap-4 overflow-hidden md:min-h-56", className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{text}</CardDescription>
      </CardHeader>
      {/* The picture: kit parts at rest, hidden from assistive tech since the text says it. */}
      <div aria-hidden className="mt-auto px-4">
        {children}
      </div>
    </Card>
  )
}

export default function LandingBento() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-6xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-24">
      <header className="flex max-w-2xl flex-col gap-3">
        <h1 className="font-heading text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">{t.heading}</h1>
        <p className="text-muted-foreground text-base sm:text-lg">{t.lead}</p>
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
        <Cell title={t.approve.title} text={t.approve.text} className="md:col-span-4">
          <div className="bg-background flex flex-col gap-3 rounded-lg border p-3">
            <div className="flex items-center gap-2 text-sm">
              <ShieldCheckIcon className="text-warning size-4 shrink-0" />
              <code className="min-w-0 flex-1 truncate font-mono text-xs">{t.command}</code>
              <SmartphoneIcon className="text-muted-foreground size-4 shrink-0" />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="outline" tabIndex={-1}>
                {t.deny}
              </Button>
              <Button size="sm" tabIndex={-1}>
                {t.allow}
              </Button>
            </div>
          </div>
        </Cell>

        <Cell title={t.machines.title} text={t.machines.text} className="md:col-span-2">
          <ul className="flex flex-col gap-2">
            {t.hosts.map((h) => (
              <li key={h.name} className="flex items-center gap-2 text-sm">
                <Status status={h.status}>
                  <StatusDot />
                </Status>
                <span className="min-w-0 flex-1 truncate">{h.name}</span>
                <span className="text-muted-foreground text-xs">{h.note}</span>
              </li>
            ))}
          </ul>
        </Cell>

        <Cell title={t.spend.title} text={t.spend.text} className="md:col-span-2">
          <div className="flex flex-col gap-2">
            <Stat>
              <StatLabel>{t.budget}</StatLabel>
              <StatValue className="tabular-nums">
                $42.10<StatUnit>{t.of}</StatUnit>
              </StatValue>
            </Stat>
            <Progress value={84} aria-label={t.budget} />
          </div>
        </Cell>

        <Cell title={t.review.title} text={t.review.text} className="md:col-span-2">
          <ul className="flex flex-col gap-1.5">
            {files.map((f) => (
              <li key={f.path} className="flex items-center gap-2 text-xs">
                <FileCodeIcon className="text-muted-foreground size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate font-mono">{f.path.split("/").pop()}</span>
                <span className="text-success font-mono tabular-nums">+{f.add}</span>
                <span className="text-destructive font-mono tabular-nums">−{f.del}</span>
              </li>
            ))}
          </ul>
        </Cell>

        <Cell title={t.keys.title} text={t.keys.text} className="md:col-span-2">
          <ul className="flex flex-col gap-2">
            {t.shortcuts.map((s) => (
              <li key={s.label} className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground min-w-0 flex-1 truncate">{s.label}</span>
                {s.keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </li>
            ))}
          </ul>
        </Cell>
      </div>
    </main>
  )
}
