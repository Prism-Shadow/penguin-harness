# Chart

Charts built on Recharts, styled by the kit.

Import from `@prismshadow/penguin-kit`: `ChartContainer`, `ChartTooltip`, `ChartTooltipContent`, `ChartLegend`, `ChartLegendContent`, `ChartStyle`, `useChartTween`.

## Props

- **ChartContainer** `config: ChartConfig`, `initialDimension?: { width: number; height: number; }`
- **ChartTooltipContent** `hideLabel?: boolean`, `hideIndicator?: boolean`, `indicator?: "dashed" | "dot" | "line"`, `nameKey?: string`, `labelKey?: string`, `valueFormatter?: (value: ValueType, name: TooltipNameType | undefined) => ReactNode`
- **ChartLegendContent** `hideIcon?: boolean`, `nameKey?: string`, `activeKey?: string`, `onItemEnter?: (key: string) => void`, `onItemLeave?: (key: string) => void`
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

The kit doesn’t wrap Recharts, so the Recharts docs apply as they are.

Pass `isAnimationActive={false}` to every series, as the examples here do, so charts don’t animate in when the page loads. When what a series shows changes later (a series toggle, new figures), spread `useChartTween(key)` on it instead: it draws settled on load and tweens each change of `key` from the old marks on the kit’s enter duration, as the interactive bar chart at the top does.

## A whole example

```tsx
import { Bar, BarChart } from "recharts"

import { ChartContainer, type ChartConfig } from "@prismshadow/penguin-kit"

const chartData = [
  { month: "January", desktop: 186, web: 80 },
  { month: "February", desktop: 305, web: 200 },
  { month: "March", desktop: 237, web: 120 },
  { month: "April", desktop: 73, web: 190 },
  { month: "May", desktop: 209, web: 130 },
  { month: "June", desktop: 214, web: 140 },
]

const chartConfig = {
  desktop: {
    label: "Desktop",
    color: "var(--kind-1)",
  },
  web: {
    label: "Web",
    color: "var(--kind-2)",
  },
} satisfies ChartConfig

export function ChartExample() {
  return (
    <ChartContainer config={chartConfig} className="min-h-[200px] w-full">
      <BarChart accessibilityLayer data={chartData}>
        <Bar isAnimationActive={false} dataKey="desktop" fill="var(--color-desktop)" radius={4} />
        <Bar isAnimationActive={false} dataKey="web" fill="var(--color-web)" radius={4} />
      </BarChart>
    </ChartContainer>
  )
}
```
