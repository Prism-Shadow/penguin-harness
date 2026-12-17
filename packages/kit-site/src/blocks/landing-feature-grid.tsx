import {
  BellRingIcon,
  GitCompareArrowsIcon,
  GaugeIcon,
  LanguagesIcon,
  MonitorSmartphoneIcon,
  PlugIcon,
  type LucideIcon,
} from "lucide-react"

import * as React from "react"

import { useKitLocale } from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "Grid of six features",
    zh: "六项功能网格",
  },
  category: "landing",
  height: 720,
  replaces: "LobeHub awesome FeatureGrid; PenguinHarness landing feature list",
} as const

const icons: LucideIcon[] = [BellRingIcon, GitCompareArrowsIcon, GaugeIcon, MonitorSmartphoneIcon, PlugIcon, LanguagesIcon]

const copy = {
  en: {
    eyebrow: "Features",
    heading: "Quiet while it works, clear when it needs you",
    features: [
      { title: "Approvals that find you", text: "A waiting command reaches your desktop, your phone and your chat app. Answer wherever you are." },
      { title: "Diffs before merges", text: "See every file a session changed, then keep it, revert it or hand it back with a note." },
      { title: "Budgets per session", text: "Set a token or cost ceiling. A run pauses at the line instead of crossing it." },
      { title: "Desktop, web and phone", text: "The same chats on every screen, picked up exactly where you left them." },
      { title: "Plugins and skills", text: "Give agents tools through MCP servers and reusable skills, per project or everywhere." },
      { title: "Chinese and English", text: "Every screen is written and laid out for both, down to the punctuation." },
    ],
  },
  zh: {
    eyebrow: "功能",
    heading: "平时不打扰，|需要你时说清楚",
    features: [
      { title: "审批随时送到你面前", text: "等待中的命令会发到电脑、手机和聊天应用，在哪儿都能处理。" },
      { title: "合并前先看差异", text: "查看会话改动过的每个文件，保留、撤销，或附上说明退回。" },
      { title: "按会话设预算", text: "设置 Token 或费用上限，到上限就暂停，不会超支。" },
      { title: "桌面、网页和手机", text: "各端对话同步，从上次离开的地方继续。" },
      { title: "插件和技能", text: "通过 MCP Server 和可复用的技能给 Agent 加工具，可按 Project 或全局启用。" },
      { title: "中文和英文", text: "每个界面都为两种语言编写和排版，细到标点。" },
    ],
  },
}

/** Chinese breaks only at the "|" phrase marks; a copy of landing-bento.tsx's `phrases`. */
function phrases(text: string) {
  return text.split("|").map((part, i) => (
    <React.Fragment key={i}>
      {i > 0 ? <wbr /> : null}
      {part}
    </React.Fragment>
  ))
}

export default function LandingFeatureGrid() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-6xl flex-col gap-12 px-4 py-16 sm:px-8 sm:py-24">
      <header className="flex max-w-2xl flex-col gap-3">
        <p className="text-muted-foreground text-sm font-medium">{t.eyebrow}</p>
        <h1 className="font-heading text-3xl leading-tight font-semibold tracking-tight text-balance break-keep wrap-break-word sm:text-4xl">{phrases(t.heading)}</h1>
      </header>
      <ul className="grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {t.features.map((f, i) => {
          const Icon = icons[i]!
          return (
            <li key={f.title} className="flex flex-col gap-3">
              <span className="bg-card flex size-9 items-center justify-center rounded-lg border shadow-xs">
                <Icon className="size-4.5" aria-hidden />
              </span>
              <h3 className="font-heading text-[15px] font-semibold">{f.title}</h3>
              <p className="text-muted-foreground text-sm leading-relaxed text-pretty">{f.text}</p>
            </li>
          )
        })}
      </ul>
    </main>
  )
}
