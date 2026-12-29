import * as React from "react"
import { Link } from "react-router"
import { AgentAvatar, Badge, Button, StatusIcon, Switch, UsageBar, UsageBarLegend, UsageBarTrack, toast, type RunStatus } from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "../site/prefs"

const copy = {
  en: {
    calm: ["Loud only when it needs you", "Running work is grey. Color comes with a question, a failure or a finished task."],
    colour: ["Color says what a thing is", "The ground stays quiet. A kind keeps its color on a tag, in a list and in a chart."],
    both: ["Every layout holds two languages", "A label wraps where it has to, and its buttons stay whole. Each layout is checked in both, from a phone to a wide window."],
    waiting: "Waiting for you",
  },
  zh: {
    calm: ["需要你的时候才出声", "正在跑的都是灰色。有问题要问、出了错或做完了，才用颜色。"],
    colour: ["颜色说明这是什么", "底色安静。同一类东西在标签、列表和图表里是同一个颜色。"],
    both: ["每个布局都放得下两种语言", "标签放不下就换行，按钮保持完整。每个布局从手机到宽屏，两种语言都检查。"],
    waiting: "等你审批",
  },
} satisfies Record<Lang, unknown>

/** Three rules of DESIGN.md, each with the thing it makes. */
export function Principles() {
  const { lang } = usePrefs()
  const t = copy[lang]
  return (
    <ul className="grid gap-x-12 gap-y-14 @3xl/page:grid-cols-3">
      <Rule to="/design/principles" title={t.calm[0]} text={t.calm[1]}>
        <Calm lang={lang} waiting={t.waiting} />
      </Rule>
      <Rule to="/design/color" title={t.colour[0]} text={t.colour[1]}>
        <Colour lang={lang} />
      </Rule>
      <Rule to="/docs/i18n" title={t.both[0]} text={t.both[1]}>
        <Both />
      </Rule>
    </ul>
  )
}

function Rule({ to, title, text, children }: { to: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col gap-5">
      <div className="flex h-44 flex-col justify-center">{children}</div>
      <div>
        <h3 className="font-heading text-lg font-medium">
          <Link to={to} className="hover:underline hover:underline-offset-4">
            {title}
          </Link>
        </h3>
        <p className="mt-1.5 text-pretty text-muted-foreground">{text}</p>
      </div>
    </li>
  )
}

const rows: { id: string; status: RunStatus; title: Record<Lang, string> }[] = [
  { id: "agent_coder", status: "running", title: { en: "Move settings to Field", zh: "设置表单迁移到 Field" } },
  { id: "agent_research", status: "running", title: { en: "Compare speech models", zh: "比较语音模型" } },
  { id: "agent_release", status: "pending", title: { en: "Publish 0.3", zh: "发布 0.3 版本" } },
  { id: "agent_docs", status: "running", title: { en: "Translate the install guide", zh: "翻译安装指南" } },
]

function Calm({ lang, waiting }: { lang: Lang; waiting: string }) {
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-3">
          <AgentAvatar id={r.id} size="sm" />
          <span className="min-w-0 flex-1 leading-tight text-balance">{r.title[lang]}</span>
          {r.status === "pending" ? <span className="text-sm">{waiting}</span> : null}
          <StatusIcon status={r.status} className="size-4" />
        </li>
      ))}
    </ul>
  )
}

const kinds = [
  { id: "code", color: "blue", value: 46, name: { en: "Code", zh: "代码" } },
  { id: "review", color: "teal", value: 27, name: { en: "Review", zh: "审查" } },
  { id: "words", color: "violet", value: 17, name: { en: "Writing", zh: "写作" } },
  { id: "research", color: "pink", value: 10, name: { en: "Research", zh: "调研" } },
] as const

function Colour({ lang }: { lang: Lang }) {
  const items = kinds.map((k) => ({ key: k.id, label: k.name[lang], value: k.value, display: `${k.value}%`, color: k.color }))
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap gap-2">
        {kinds.map((k) => (
          <Badge key={k.id} color={k.color}>
            {k.name[lang]}
          </Badge>
        ))}
      </div>
      <UsageBar items={items} label={lang === "zh" ? "这周的对话" : "This week’s chats"}>
        <UsageBarTrack />
        <UsageBarLegend />
      </UsageBar>
    </div>
  )
}

const settings = {
  zh: { name: "完成后通知我", hint: "窗口不在前面时", button: "发一条试试", sent: "修好上传测试", body: "跑了 20 次，全部通过。" },
  en: { name: "Notify me when done", hint: "While the window is behind others", button: "Send a test", sent: "Fixed the upload test", body: "Twenty runs, all passed." },
}

function Both() {
  return (
    <div className="flex flex-col gap-6">
      {(["zh", "en"] as const).map((l) => (
        <Setting key={l} lang={l} />
      ))}
    </div>
  )
}

function Setting({ lang }: { lang: Lang }) {
  const [on, setOn] = React.useState(true)
  const t = settings[lang]
  return (
    <div lang={lang === "zh" ? "zh-CN" : "en"} className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{t.name}</p>
        <p className="text-sm text-muted-foreground">{t.hint}</p>
      </div>
      <Button variant="outline" size="sm" disabled={!on} onClick={() => toast.success(t.sent, { description: t.body })}>
        {t.button}
      </Button>
      <Switch aria-label={t.name} checked={on} onCheckedChange={setOn} />
    </div>
  )
}
