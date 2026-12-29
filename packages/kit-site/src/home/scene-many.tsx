import * as React from "react"
import {
  AgentAvatar,
  AnimatedNumber,
  Button,
  Card,
  StatusIcon,
  cn,
} from "@prismshadow/penguin-kit"

import type { Lang } from "../site/prefs"
import { at, type Script } from "./use-script"

/** Seconds of the scene: every one of them, some chats write their next line. */
const TICKS = 26
const ASKS = 9
const ANSWERED = 15
export const manyScript: Script = [
  ...Array.from({ length: TICKS }, (_, i) => [`t${i}`, 620] as const),
  ["rest", 2600],
]

interface Chat {
  agent: string
  machine: string
  title: Record<Lang, string>
  /** The lines it writes, and the ticks they come on. */
  lines: Record<Lang, string[]>
  every: number
  from: number
  /** It stops to ask, and goes on when it has its answer. */
  asks?: Record<Lang, string>
  /** What it writes when the answer is no: its last line. */
  denied?: Record<Lang, string>
  ends?: true
}

const chats: Chat[] = [
  {
    agent: "agent_coder",
    machine: "build-box-02",
    title: { en: "Move settings to Field", zh: "设置表单迁移到 Field" },
    every: 2,
    from: 0,
    lines: {
      en: ["Read settings/page.tsx", "Read components/field.tsx", "Edited settings/page.tsx  +64 −97", "Ran pnpm typecheck", "Edited settings/account.tsx  +31 −48", "Ran pnpm test settings", "Edited settings/models.tsx  +22 −40", "Ran pnpm typecheck", "Read settings/usage.tsx", "Edited settings/usage.tsx  +18 −25", "Ran pnpm test settings", "Edited settings/help.tsx  +6 −9", "Ran pnpm lint"],
      zh: ["读取 settings/page.tsx", "读取 components/field.tsx", "编辑 settings/page.tsx  +64 −97", "运行 pnpm typecheck", "编辑 settings/account.tsx  +31 −48", "运行 pnpm test settings", "编辑 settings/models.tsx  +22 −40", "运行 pnpm typecheck", "读取 settings/usage.tsx", "编辑 settings/usage.tsx  +18 −25", "运行 pnpm test settings", "编辑 settings/help.tsx  +6 −9", "运行 pnpm lint"],
    },
  },
  {
    agent: "agent_reviewer",
    machine: "this-mac",
    title: { en: "Review pull request #408", zh: "审查拉取请求 #408" },
    every: 3,
    from: 1,
    ends: true,
    lines: {
      en: ["Read 14 changed files", "Searched for callers of openDock", "Found a listener that is never removed", "Ran pnpm test dock", "Wrote 3 comments", "Approved with comments"],
      zh: ["读取 14 个改动文件", "搜索 openDock 的调用处", "发现一个没有移除的监听器", "运行 pnpm test dock", "写下 3 条评论", "带评论通过"],
    },
  },
  {
    agent: "agent_release",
    machine: "this-mac",
    title: { en: "Publish version 0.3", zh: "发布 0.3 版本" },
    every: 2,
    from: 0,
    asks: { en: "Upload the installers to the public download page?", zh: "把安装包上传到公开下载页？" },
    denied: { en: "Not uploaded, the files stay here", zh: "没有上传，文件留在本机" },
    lines: {
      en: ["Read changelog/unreleased", "Wrote RELEASE.md", "Built the macOS app", "Built the Windows installer", "Signed 4 files", "Uploaded 4 installers", "Checked every download link", "Published the notes", "Told the team channel", "Closed 12 issues", "Tagged v0.3.0"],
      zh: ["读取 changelog/unreleased", "写好 RELEASE.md", "构建 macOS 应用", "构建 Windows 安装包", "给 4 个文件签名", "上传了 4 个安装包", "检查每个下载链接", "发布更新说明", "通知了团队频道", "关闭 12 个 issue", "打上标签 v0.3.0"],
    },
  },
  {
    agent: "agent_research",
    machine: "gpu-runner",
    title: { en: "Compare three speech models", zh: "比较三个语音模型" },
    every: 4,
    from: 2,
    lines: {
      en: ["Loaded 1,200 recordings", "Model A: 6.1% words wrong", "Model B: 4.8% words wrong", "Model C: 5.2% words wrong", "Listened to the 40 worst", "Wrote the comparison"],
      zh: ["载入 1,200 段录音", "模型 A：错字率 6.1%", "模型 B：错字率 4.8%", "模型 C：错字率 5.2%", "听了最差的 40 段", "写好对比报告"],
    },
  },
  {
    agent: "agent_docs",
    machine: "this-mac",
    title: { en: "Translate the install guide", zh: "翻译安装指南" },
    every: 3,
    from: 2,
    lines: {
      en: ["Read guide/install.md", "Translated 4 of 11 sections", "Looked up 6 terms in the glossary", "Translated 9 of 11 sections", "Checked 23 links", "Wrote guide/install.zh.md", "Ran pnpm check:links", "Opened a pull request"],
      zh: ["读取 guide/install.md", "译完 4 / 11 节", "在术语表里查了 6 个词", "译完 9 / 11 节", "检查 23 个链接", "写好 guide/install.zh.md", "运行 pnpm check:links", "开了拉取请求"],
    },
  },
  {
    agent: "agent_watch",
    machine: "build-box-02",
    title: { en: "Watch last night’s build", zh: "盯着昨晚的构建" },
    every: 5,
    from: 0,
    lines: {
      en: ["Linux: 412 tests pass", "macOS: 412 tests pass", "Windows: 409 of 412 pass", "Opened an issue for the 3", "Ran the 3 again", "All pass on the second run"],
      zh: ["Linux：412 个测试通过", "macOS：412 个测试通过", "Windows：412 个里通过 409 个", "为剩下 3 个开了 issue", "重跑这 3 个", "第二次全部通过"],
    },
  },
]

const copy = {
  en: { running: "running", waiting: "waiting for you", tokens: "tokens", allow: "Allow", deny: "Deny" },
  zh: { running: "个在跑", waiting: "个在等你", tokens: "Token", allow: "允许", deny: "拒绝" },
} satisfies Record<Lang, Record<string, string>>

/** Six chats at once. They work without a word of colour until one of them needs the person. */
export function ManyScene({ step, go, lang }: { step: number; go: (step: number) => void; lang: Lang }) {
  const t = copy[lang]
  const tick = Math.min(step, TICKS - 1)
  const waits = tick >= ASKS && tick < ANSWERED
  const [denied, setDenied] = React.useState(false)
  const list = denied ? chats.map((c) => (c.asks ? stopped(c) : c)) : chats
  const ended = list.filter((c) => c.ends && linesAt(c, tick) >= c.lines[lang].length).length
  return (
    // ui-allow page-background: the recessed ground of the stage, which the six cards stand on
    <div className="flex h-full flex-col gap-4 bg-surface p-4 md:p-6">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <p className="flex items-baseline gap-2">
          <span className="text-4xl leading-none tabular-nums md:text-5xl">{list.length - ended - (waits ? 1 : 0)}</span>
          {t.running}
        </p>
        <p className={cn("flex items-baseline gap-2 transition-opacity duration-(--duration-spring-effects-default)", !waits && "opacity-40")}>
          <span className="text-4xl leading-none tabular-nums md:text-5xl">{waits ? 1 : 0}</span>
          {t.waiting}
        </p>
        <p className="ms-auto text-sm text-muted-foreground tabular-nums max-sm:hidden">
          <AnimatedNumber value={184_200 + tick * 7_430} /> {t.tokens}
        </p>
      </div>
      <ul className="grid min-h-0 flex-1 gap-3 max-sm:grid-rows-3 sm:grid-cols-2 sm:grid-rows-3 xl:grid-cols-3 xl:grid-rows-2">
        {list.map((c, i) => (
          <ChatPane
            key={c.agent}
            chat={c}
            lang={lang}
            shown={linesAt(c, tick)}
            waits={c.asks !== undefined && waits}
            onAnswer={(yes) => {
              setDenied(!yes)
              go(at(manyScript, `t${ANSWERED}`))
            }}
            // A phone has room for three: the one that asks is among them.
            className={i > 2 ? "max-sm:hidden" : undefined}
          />
        ))}
      </ul>
    </div>
  )
}

/** The same chat after a no: what it had done, and one line more. */
function stopped(chat: Chat): Chat {
  const done = linesAt(chat, ASKS)
  const cut = (lang: Lang) => [...chat.lines[lang].slice(0, done), chat.denied![lang]]
  return { ...chat, ends: true, lines: { en: cut("en"), zh: cut("zh") } }
}

function linesAt(chat: Chat, tick: number) {
  // While it waits it writes nothing.
  const own = chat.asks ? Math.min(tick, ASKS) + Math.max(0, tick - ANSWERED) : tick
  return Math.min(chat.lines.en.length, Math.max(0, Math.floor((own - chat.from) / chat.every) + 1))
}

const LINE = 1.625
const ChatPane = React.memo(function ChatPane({
  chat,
  lang,
  shown,
  waits,
  onAnswer,
  className,
}: {
  chat: Chat
  lang: Lang
  shown: number
  waits: boolean
  onAnswer: (yes: boolean) => void
  className?: string
}) {
  const t = copy[lang]
  const lines = chat.lines[lang]
  const ended = chat.ends && shown >= lines.length
  return (
    <li className={cn("min-h-0", className)}>
      <Card flush className="h-full gap-0">
      <div className="flex items-center gap-2.5 px-3 pt-3 pb-2">
        <AgentAvatar id={chat.agent} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{chat.title[lang]}</p>
        </div>
        <StatusIcon status={waits ? "pending" : ended ? "success" : "running"} className="size-4" />
      </div>
      {/* The lines hang from the bottom, the newest last; a new one lifts the others by one line. */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <ol
          className="absolute inset-x-3 top-full font-mono text-xs transition-[translate] duration-(--duration-spring-spatial-default) ease-(--ease-spring-spatial-default) motion-reduce:transition-none"
          style={{ translate: `0 ${-shown * LINE - 0.625}rem`, lineHeight: `${LINE}rem` }}
        >
          {lines.map((line, i) => (
            <li key={line + i} className={cn("truncate transition-[color,opacity] duration-(--duration-spring-effects-slow)", i === shown - 1 ? "text-foreground" : "text-muted-foreground", i >= shown && "opacity-0")}>
              {line}
            </li>
          ))}
        </ol>
        <div
          inert={!waits}
          className={cn(
            "absolute inset-0 flex flex-col justify-end gap-2.5 bg-card px-3 pb-3 transition-[opacity,visibility] duration-(--duration-spring-effects-default)",
            !waits && "invisible opacity-0"
          )}
        >
          <p className="text-pretty">{chat.asks?.[lang]}</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => onAnswer(true)}>
              {t.allow}
            </Button>
            <Button size="sm" variant="outline" onClick={() => onAnswer(false)}>
              {t.deny}
            </Button>
          </div>
        </div>
      </div>
      </Card>
    </li>
  )
})
