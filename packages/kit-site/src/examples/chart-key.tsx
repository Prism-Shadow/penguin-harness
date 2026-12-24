"use client"

import * as React from "react"

import { ChartKey, type ChartKeyItem } from "@prismshadow/penguin-kit"

const items: ChartKeyItem[] = [
  { key: "thinking", label: "Thinking", color: "var(--kind-1)" },
  { key: "reply", label: "Reply", color: "var(--kind-2)" },
  { key: "tools", label: "Tool calls", color: "var(--kind-3)" },
  { key: "rate", label: "Success rate", color: "var(--foreground)", shape: "dash" },
]

export default function ChartKeyDemo() {
  const [active, setActive] = React.useState<string | null>(null)
  return (
    <ChartKey
      aria-label="What the colors stand for"
      items={items}
      activeKey={active}
      onItemEnter={setActive}
      onItemLeave={() => setActive(null)}
    />
  )
}
