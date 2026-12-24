"use client"

import * as React from "react"
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts"

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  formatTokenCount,
  Segmented,
  SegmentedItem,
  Stat,
  StatValue,
  useChartTween,
} from "@prismshadow/penguin-kit"

import { dailyTokensK } from "../blocks/demo-data"

export const description = "An interactive bar chart"

// June 2026, day by day: the tokens the agents read and wrote.
const chartData = dailyTokensK.map((d) => ({
  date: `2026-06-${String(d.day).padStart(2, "0")}T00:00`,
  input: d.input * 1000,
  output: d.output * 1000,
}))

const chartConfig = {
  input: {
    label: "Input tokens",
    color: "var(--kind-1)",
  },
  output: {
    label: "Output tokens",
    color: "var(--kind-2)",
  },
} satisfies ChartConfig

export function ChartDemo() {
  const [activeChart, setActiveChart] = React.useState<keyof typeof chartConfig>("input")

  const total = React.useMemo(
    () => ({
      input: chartData.reduce((acc, curr) => acc + curr.input, 0),
      output: chartData.reduce((acc, curr) => acc + curr.output, 0),
    }),
    []
  )
  // The bars grow to their new heights on a switch; on load they stand.
  const tween = useChartTween(activeChart)

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>Tokens per day</CardTitle>
        <CardDescription>June 2026</CardDescription>
        <CardAction>
          <Segmented
            size="sm"
            aria-label="Tokens"
            value={activeChart}
            onValueChange={(value) => setActiveChart(value as keyof typeof chartConfig)}
          >
            <SegmentedItem value="input">{chartConfig.input.label}</SegmentedItem>
            <SegmentedItem value="output">{chartConfig.output.label}</SegmentedItem>
          </Segmented>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Stat>
          <StatValue>{formatTokenCount(total[activeChart])}</StatValue>
        </Stat>
        <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full">
          <BarChart
            accessibilityLayer
            data={chartData}
            margin={{
              left: 12,
              right: 12,
            }}
          >
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={32}
              tickFormatter={(value) => {
                const date = new Date(value)
                return date.toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })
              }}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  valueFormatter={(value) => formatTokenCount(Number(value))}
                  labelFormatter={(value) => {
                    return new Date(value).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })
                  }}
                />
              }
            />
            <Bar {...tween} dataKey={activeChart} fill={`var(--color-${activeChart})`} />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
