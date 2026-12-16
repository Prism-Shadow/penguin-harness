"use client"

import * as React from "react"
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  formatTokenCount,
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
  views: {
    label: "Tokens",
  },
  input: {
    label: "Input tokens",
    color: "var(--chart-1)",
  },
  output: {
    label: "Output tokens",
    color: "var(--chart-2)",
  },
} satisfies ChartConfig

export function ChartDemo() {
  const [activeChart, setActiveChart] =
    React.useState<keyof typeof chartConfig>("input")

  const total = React.useMemo(
    () => ({
      input: chartData.reduce((acc, curr) => acc + curr.input, 0),
      output: chartData.reduce((acc, curr) => acc + curr.output, 0),
    }),
    []
  )
  // Settled on load. A switch to the other series tweens the bars to their new heights while
  // their colour fades to the new series on the effects token, so the plot is never empty mid-swap;
  // the axis stays. Under reduced motion the heights jump and only the colour fade stays.
  const tween = useChartTween(activeChart)

  return (
    <Card className="w-full py-0 pb-4">
      <CardHeader className="flex flex-col items-stretch border-b p-0! sm:flex-row">
        <div className="flex flex-1 flex-col justify-center gap-1 px-6 pt-4 pb-3 sm:py-0!">
          <CardTitle>Tokens per day</CardTitle>
          <CardDescription>June 2026</CardDescription>
        </div>
        <div className="flex">
          {["input", "output"].map((key) => {
            const chart = key as keyof typeof chartConfig
            return (
              <button
                key={chart}
                type="button"
                data-active={activeChart === chart}
                aria-pressed={activeChart === chart}
                className="relative z-30 flex flex-1 flex-col justify-center gap-1 border-t px-6 py-4 text-left outline-none transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) even:border-l focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[active=true]:bg-muted data-[active=true]:font-medium sm:border-t-0 sm:border-l sm:px-8 sm:py-6"
                onClick={() => setActiveChart(chart)}
              >
                <span className="text-xs whitespace-nowrap text-muted-foreground">
                  {chartConfig[chart].label}
                </span>
                <span className="text-lg leading-none font-bold sm:text-3xl">
                  {formatTokenCount(total[key as keyof typeof total])}
                </span>
              </button>
            )
          })}
        </div>
      </CardHeader>
      <CardContent className="px-2 sm:p-6">
        <ChartContainer
          config={chartConfig}
          // The bars inherit their fill from the plot, which fades it on the effects token: Recharts
          // redraws the bar paths on a switch, so they cannot carry a transition of their own. Under
          // reduced motion the layers between the plot and the paths carry no transition: the global
          // reduced-motion jump would give each a 0.01ms one, and the inherited fill would reach the
          // paths a frame per layer, in steps, long after the plot's own fade.
          style={{ fill: `var(--color-${activeChart})` }}
          className="aspect-auto h-[250px] w-full transition-[fill] duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default) motion-reduce:duration-(--duration-spring-effects-fast)! motion-reduce:ease-(--ease-spring-effects-fast) [&_.recharts-bar-rectangle_path]:fill-[inherit] motion-reduce:[&_:is(:has(.recharts-bar-rectangle),.recharts-bar-rectangle,.recharts-bar-rectangle_*)]:transition-none!"
        >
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
