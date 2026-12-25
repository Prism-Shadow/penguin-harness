"use client"

import { useState } from "react"
import { BarChart, CartesianGrid, XAxis } from "recharts"

import {
  ChartBar,
  ChartContainer,
  ChartKey,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

const chartConfig = {
  review: { label: "Code review", color: "var(--kind-1)" },
  docs: { label: "Docs", color: "var(--kind-2)" },
  research: { label: "Research", color: "var(--kind-3)" },
  other: { label: "Other", color: "var(--muted-foreground)" },
} satisfies ChartConfig

const keys = Object.keys(chartConfig) as (keyof typeof chartConfig)[]

const chartData = Array.from({ length: 30 }, (_, i) => ({
  day: String(i + 1),
  review: 20 + ((i * 17) % 23),
  docs: 8 + ((i * 7) % 19),
  research: 5 + ((i * 11) % 13),
  other: 2 + (i % 5),
}))

export default function ChartBarExample() {
  const [active, setActive] = useState<string | null>(null)
  return (
    <div className="flex w-full flex-col gap-3">
      <ChartContainer config={chartConfig} className="aspect-auto h-56 w-full">
        <BarChart accessibilityLayer data={chartData}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} />
          <ChartTooltip content={<ChartTooltipContent hideLabel />} />
          {keys.map((key, i) => (
            <ChartBar
              key={key}
              dataKey={key}
              stackId="requests"
              fill={`var(--color-${key})`}
              fillOpacity={active === null || active === key ? 1 : 0.3}
              radius={i === keys.length - 1 ? [3, 3, 0, 0] : 0}
              onMouseEnter={() => setActive(key)}
              onMouseLeave={() => setActive(null)}
            />
          ))}
        </BarChart>
      </ChartContainer>
      <ChartKey
        aria-label="What the colors stand for"
        items={keys.map((key) => ({ key, ...chartConfig[key] }))}
        activeKey={active}
        onItemEnter={setActive}
        onItemLeave={() => setActive(null)}
      />
    </div>
  )
}
