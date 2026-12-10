import * as React from "react"
import { FileCodeIcon, SmartphoneIcon } from "lucide-react"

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
  StatusIcon,
  cn,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { machineName, machines, machineStatus, usd, waitingSessions, weeklyBudget, weeklyBudgetPercent } from "./demo-data"

// The one waiting approval, the same command the home card and the dashboard count.
const waitingCommand = waitingSessions[0].waitingFor?.command ?? ""

export const meta = {
  description: {
    en: "Bento grid of five features",
    zh: "五格功能拼贴",
  },
  category: "landing",
  height: 900,
  replaces: "LobeHub awesome bento and feature cards",
} as const

const copy = {
  en: {
    heading: "Everything an agent run needs, on one screen",
    approve: { title: "Approve from anywhere", text: "A command waits for you on your desk and on your phone. Allow it or deny it from either." },
    command: waitingCommand,
    allow: "Allow once",
    deny: "Deny",
    machines: { title: "Every machine in one list", text: "See which machine is free before you start a run." },
    sessions: (n: number) => (n === 1 ? "1 session" : `${n} sessions`),
    offline: "Offline",
    spend: { title: "Spend you can see", text: "Tokens and cost per session, with a budget that stops a run before it surprises you." },
    budget: "Last 7 days",
    of: `of ${usd(weeklyBudget.limit).replace(".00", "")}`,
    review: { title: "Review before you merge", text: "Every file an agent touched, with its diff." },
    keys: { title: "Keyboard first", text: "Every action has a key. Press it, don’t hunt for it." },
    shortcuts: [
      { label: "Command palette", keys: ["⌘", "K"] },
      { label: "Allow once", keys: ["⌘", "↵"] },
      { label: "New session", keys: ["⌘", "N"] },
    ],
  },
  zh: {
    // "|" marks a phrase boundary: Chinese display lines break only there (see `phrases`).
    heading: "一次 Agent 运行|需要的一切，|都在一屏里",
    approve: { title: "随时随地批准", text: "命令会同时在电脑和手机上等你处理，在哪边都能允许或拒绝。" },
    command: waitingCommand,
    allow: "仅本次允许",
    deny: "拒绝",
    machines: { title: "所有机器，一张列表", text: "开始运行前，先看哪台机器空闲。" },
    sessions: (n: number) => `${n} 个会话`,
    offline: "离线",
    spend: { title: "花费一目了然", text: "每个会话的 Token 和费用，超出预算前自动停止。" },
    budget: "近 7 天",
    of: `/ ${usd(weeklyBudget.limit).replace(".00", "")}`,
    review: { title: "合并前先审查", text: "Agent 动过的每个文件，连同它的差异。" },
    keys: { title: "键盘优先", text: "每个操作都有快捷键，按下即可，不必四处找。" },
    shortcuts: [
      { label: "命令面板", keys: ["⌘", "K"] },
      { label: "仅本次允许", keys: ["⌘", "↵"] },
      { label: "新建会话", keys: ["⌘", "N"] },
    ],
  },
}

// The waiting session's changes (demo-data.ts), the same files the dock's Changes counts.
const files = waitingSessions[0].files ?? []

/**
 * Chinese has no spaces, so a balanced display line can break before a particle ("需要/的一切"). The
 * copy marks its phrase boundaries with "|"; these become <wbr>, and `break-keep` allows a break
 * nowhere else (`wrap-break-word` still splits a phrase that cannot fit a line on its own).
 */
function phrases(text: string) {
  return text.split("|").map((part, i) => (
    <React.Fragment key={i}>
      {i > 0 ? <wbr /> : null}
      {part}
    </React.Fragment>
  ))
}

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
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  // The same machines, in the same states, as every other block (demo-data.ts).
  const hosts = [machines.local, machines.buildBox, machines.gpuRunner].map((m) => ({
    name: machineName(m, lang),
    status: machineStatus(m.online),
    note: m.online ? t.sessions(m.sessions) : t.offline,
  }))
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-6xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-24">
      <header className="flex max-w-2xl flex-col gap-3">
        <h1 className="font-heading text-3xl leading-tight font-semibold tracking-tight text-balance break-keep wrap-break-word sm:text-4xl">{phrases(t.heading)}</h1>
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
        <Cell title={t.approve.title} text={t.approve.text} className="md:col-span-4">
          <div className="bg-background flex flex-col gap-3 rounded-lg border p-3">
            <div className="flex items-center gap-2 text-sm">
              {/* Waiting for the person: the hourglass, as on every screen that shows this command. */}
              <StatusIcon status="pending" className="size-4" />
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
            {hosts.map((h) => (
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
                {usd(weeklyBudget.spent)}
                <StatUnit>{t.of}</StatUnit>
              </StatValue>
            </Stat>
            <Progress value={weeklyBudgetPercent} aria-label={t.budget} />
          </div>
        </Cell>

        <Cell title={t.review.title} text={t.review.text} className="md:col-span-2">
          <ul className="flex flex-col gap-1.5">
            {files.map((f) => (
              <li key={f.path} className="flex items-center gap-2 text-xs">
                <FileCodeIcon className="text-muted-foreground size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate font-mono">{f.path.split("/").pop()}</span>
                <span className="text-success font-mono tabular-nums">+{f.added}</span>
                <span className="text-destructive font-mono tabular-nums">−{f.removed}</span>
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
