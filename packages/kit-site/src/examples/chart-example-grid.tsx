"use client"

import { Bar, BarChart, CartesianGrid } from "recharts"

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
    color: "var(--chart-1)",
  },
  web: {
    label: "Web",
    color: "var(--chart-2)",
  },
} satisfies ChartConfig

export function ChartBarDemoGrid() {
  return (
    <ChartContainer config={chartConfig} className="min-h-[200px] w-full">
      <BarChart accessibilityLayer data={chartData}>
        <CartesianGrid vertical={false} />
        <Bar isAnimationActive={false} dataKey="desktop" fill="var(--color-desktop)" radius={4} />
        <Bar isAnimationActive={false} dataKey="web" fill="var(--color-web)" radius={4} />
      </BarChart>
    </ChartContainer>
  )
}
