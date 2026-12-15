"use client"

import * as React from "react"
import { BotIcon, MessageSquareIcon, ServerIcon, SettingsIcon } from "lucide-react"

import { Badge, TabBar, TabBarItem } from "@prismshadow/penguin-kit"

import { agentMonthSpend, models, usd, waitingSessions } from "../blocks/demo-data"

const items = [
  {
    value: "sessions",
    label: "Chats",
    icon: MessageSquareIcon,
    // The sessions waiting for an approval.
    badge: waitingSessions.length,
    rows: [
      { title: "Fix flaky e2e in session list", meta: models.sonnet.name },
      { title: "Migrate settings forms to Field", meta: models.opus.name },
      { title: "Draft release notes for 0.3", meta: models.haiku.name },
    ],
  },
  {
    value: "agents",
    label: "Agents",
    icon: BotIcon,
    badge: 0,
    rows: [
      // What each agent spent this month.
      { title: "Coder", meta: usd(agentMonthSpend[0].spent) },
      { title: "Reviewer", meta: usd(agentMonthSpend[1].spent) },
      { title: "Planner", meta: usd(agentMonthSpend[2].spent) },
    ],
  },
  {
    value: "machines",
    label: "Machines",
    icon: ServerIcon,
    badge: 0,
    rows: [
      { title: "This machine", meta: "Online" },
      { title: "build-box-02", meta: "Online" },
      { title: "gpu-runner", meta: "Offline" },
    ],
  },
  {
    value: "settings",
    label: "Settings",
    icon: SettingsIcon,
    badge: 0,
    rows: [
      { title: "General", meta: null },
      { title: "Models", meta: null },
      { title: "Usage limits", meta: null },
    ],
  },
]

export default function TabBarDemo() {
  const [active, setActive] = React.useState("sessions")
  const current = items.find((item) => item.value === active) ?? items[0]
  return (
    <div className="bg-background flex h-[28rem] w-full max-w-sm flex-col overflow-hidden rounded-xl border">
      <div className="min-h-0 flex-1 overflow-auto px-4 pt-4">
        <h3 className="text-base font-semibold">{current.label}</h3>
        <ul className="divide-y text-sm">
          {current.rows.map((row) => (
            <li key={row.title} className="flex min-w-0 flex-col gap-0.5 py-2.5">
              <span className="truncate font-medium">{row.title}</span>
              {row.meta && <span className="text-muted-foreground text-xs">{row.meta}</span>}
            </li>
          ))}
        </ul>
      </div>
      <TabBar aria-label="App">
        {items.map((item) => (
          <TabBarItem
            key={item.value}
            isActive={active === item.value}
            onClick={() => setActive(item.value)}
          >
            <item.icon />
            <span>{item.label}</span>
            {item.badge > 0 && <Badge className="h-4 min-w-4 px-1 text-[10px]">{item.badge}</Badge>}
          </TabBarItem>
        ))}
      </TabBar>
    </div>
  )
}
