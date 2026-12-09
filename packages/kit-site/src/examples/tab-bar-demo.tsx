"use client"

import * as React from "react"
import { BotIcon, MessageSquareIcon, ServerIcon, SettingsIcon } from "lucide-react"

import { Badge, TabBar, TabBarItem } from "@prismshadow/penguin-kit"

const items = [
  { value: "sessions", label: "Sessions", icon: MessageSquareIcon, badge: 2 },
  { value: "agents", label: "Agents", icon: BotIcon, badge: 0 },
  { value: "machines", label: "Machines", icon: ServerIcon, badge: 0 },
  { value: "settings", label: "Settings", icon: SettingsIcon, badge: 0 },
]

export default function TabBarDemo() {
  const [active, setActive] = React.useState("sessions")
  return (
    <div className="bg-background flex h-[28rem] w-full max-w-sm flex-col overflow-hidden rounded-xl border">
      <div className="text-muted-foreground flex-1 p-4 text-sm">
        {items.find((item) => item.value === active)?.label}
      </div>
      <TabBar aria-label="Main">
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
