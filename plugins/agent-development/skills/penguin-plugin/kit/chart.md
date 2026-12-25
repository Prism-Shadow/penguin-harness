# Chart

Charts built on Recharts, styled by the kit.

Import from `@prismshadow/penguin-kit`: `ChartContainer`, `ChartBar`, `ChartTooltip`, `ChartTooltipContent`, `ChartLegend`, `ChartLegendContent`, `ChartKey`, `ChartSwatch`, `ChartStyle`, `useChartTween`.

## Props

- **ChartContainer** `config: ChartConfig`, `initialDimension?: { width: number; height: number; }`
- **ChartTooltipContent** `hideLabel?: boolean`, `hideIndicator?: boolean`, `indicator?: "dashed" | "dot" | "line"`, `nameKey?: string`, `labelKey?: string`, `valueFormatter?: (value: ValueType, name: TooltipNameType | undefined) => ReactNode`
- **ChartLegendContent** `hideIcon?: boolean`, `nameKey?: string`, `activeKey?: string`, `onItemEnter?: (key: string) => void`, `onItemLeave?: (key: string) => void`
- **ChartKey** `items: readonly ChartKeyItem[]`, `activeKey?: string`, `onItemEnter?: (key: string) => void`, `onItemLeave?: (key: string) => void`
- **ChartSwatch** `color: string`, `shape?: "dash" | "square"`
- **ChartStyle** `id: string`, `config: ChartConfig`

## Component

You build a chart from Recharts’ own components and add the kit’s parts, such as `ChartTooltip`, only where you need them.

```tsx
import { Bar, BarChart } from "recharts"

import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@prismshadow/penguin-kit"

const data = [
  { month: "January", value: 186 },
  { month: "February", value: 305 },
]

const config = {
  value: { label: "Sessions", color: "var(--chart-1)" },
} satisfies ChartConfig

export function MyChart() {
  return (
    <ChartContainer config={config}>
      <BarChart data={data}>
        <Bar isAnimationActive={false} dataKey="value" />
        <ChartTooltip content={<ChartTooltipContent />} />
      </BarChart>
    </ChartContainer>
  )
}
```

The kit doesn’t wrap Recharts, so the Recharts docs apply as they are. The one part that takes a Recharts part’s place is `ChartBar`, for charts with many bars.

Pass `isAnimationActive={false}` to every series, as the examples here do, so charts don’t animate in when the page loads. When what a series shows changes later (a series toggle, new figures), spread `useChartTween(key)` on it instead: it draws settled on load and tweens each change of `key` from the old marks on the kit’s enter duration, as the interactive bar chart at the top does.

## A whole example

```tsx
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
```
