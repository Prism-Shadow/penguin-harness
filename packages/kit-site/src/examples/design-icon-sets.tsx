"use client"

// The other two sets in use: Kubai icons in PenguinHarness's sidebar (through NavIcon: destinations
// in colour, controls in line), and
// Simple Icons brand marks beside model names (through brandMark), with an initial where Simple
// Icons has no mark.
import {
  BotIcon,
  MessageCircleIcon,
  ServerIcon,
} from "kubai-icons-react"
import { ChevronDownIcon, PlusIcon } from "kubai-icons-react/line"

import { cn, ModelSelectorLogo } from "@prismshadow/penguin-kit"

import { brandMark } from "../site/brand-mark"
import { NavIcon } from "../site/nav-icon"

const nav = [
  { icon: MessageCircleIcon, label: "Sessions", active: true },
  { icon: BotIcon, label: "Agents" },
  { icon: ServerIcon, label: "Machines" },
]

const models = [
  { provider: "Anthropic", name: "Claude Opus 5.5" },
  { provider: "Google", name: "Gemini 2.5 Pro" },
  { provider: "OpenAI", name: "GPT-5" },
]

export function DesignIconSets() {
  return (
    <div className="grid w-full max-w-md grid-cols-1 gap-6 sm:grid-cols-2">
      <figure className="flex flex-col gap-2">
        <ul className="bg-sidebar text-sidebar-foreground flex flex-col gap-0.5 rounded-lg border p-2 text-sm">
          {/* Controls stay in Kubai's line style; only destinations take a colour. */}
          <li className="text-muted-foreground flex h-8 items-center gap-1 px-2 text-xs font-medium">
            <span className="min-w-0 flex-1 truncate">Workspace</span>
            <NavIcon icon={ChevronDownIcon} aria-hidden />
            <NavIcon icon={PlusIcon} aria-hidden />
          </li>
          {nav.map((item) => (
            <li
              key={item.label}
              className={cn(
                "flex h-8 items-center gap-2 rounded-md px-2",
                item.active && "bg-sidebar-accent text-sidebar-accent-foreground font-medium",
              )}
            >
              <NavIcon icon={item.icon} aria-hidden />
              {item.label}
            </li>
          ))}
        </ul>
        <figcaption className="text-muted-foreground text-xs">Kubai · PenguinHarness sidebar</figcaption>
      </figure>
      <figure className="flex flex-col gap-2">
        <ul className="bg-popover text-popover-foreground flex flex-col gap-0.5 rounded-lg border p-2 text-sm">
          {models.map((m) => (
            <li key={m.provider} className="flex h-8 items-center gap-2 rounded-md px-2">
              <ModelSelectorLogo provider={m.provider}>{brandMark(m.provider)}</ModelSelectorLogo>
              <span className="min-w-0 truncate">{m.name}</span>
            </li>
          ))}
        </ul>
        <figcaption className="text-muted-foreground text-xs">Simple Icons · brand marks</figcaption>
      </figure>
    </div>
  )
}
