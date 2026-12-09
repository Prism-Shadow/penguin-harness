import {
  AnchorIcon,
  BirdIcon,
  BoxIcon,
  CloudyIcon,
  FlameIcon,
  HexagonIcon,
  LeafIcon,
  MountainSnowIcon,
  type LucideIcon,
} from "lucide-react"

import { useKitLocale } from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "Logo wall of the teams who use it",
    zh: "使用团队的标志墙",
  },
  category: "landing",
  height: 420,
  replaces: "LobeHub awesome logo marquee",
} as const

/** Made-up teams: a generic icon and a neutral wordmark each. */
const logos: { name: string; icon: LucideIcon }[] = [
  { name: "Northwind", icon: CloudyIcon },
  { name: "Glacier Labs", icon: MountainSnowIcon },
  { name: "Ember", icon: FlameIcon },
  { name: "Harbor", icon: AnchorIcon },
  { name: "Hexwork", icon: HexagonIcon },
  { name: "Fernway", icon: LeafIcon },
  { name: "Petrel", icon: BirdIcon },
  { name: "Cratebox", icon: BoxIcon },
]

const copy = {
  en: { heading: "Used by teams who ship with agents every day", label: "Teams using it" },
  zh: { heading: "每天和 Agent 一起交付的团队都在用", label: "正在使用的团队" },
}

export default function LandingLogoWall() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-5xl flex-col items-center justify-center gap-8 px-4 py-16 sm:px-8">
      <h1 className="text-muted-foreground text-center text-sm font-medium text-balance">{t.heading}</h1>
      <ul aria-label={t.label} className="grid w-full grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4 sm:gap-y-10">
        {logos.map(({ name, icon: Icon }) => (
          <li key={name} className="text-muted-foreground flex h-16 items-center justify-center gap-2.5">
            <Icon className="size-6 shrink-0" aria-hidden />
            <span className="font-heading text-lg font-semibold tracking-tight whitespace-nowrap">{name}</span>
          </li>
        ))}
      </ul>
    </main>
  )
}
