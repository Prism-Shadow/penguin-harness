"use client"

import * as React from "react"
import { Area, AreaChart, CartesianGrid, XAxis } from "recharts"

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

export const title = "Area Chart - Interactive"
export const description = "An interactive area chart with a range picker"

const chartData = [
  { date: "2026-04-01", running: 245, waiting: 137 },
  { date: "2026-04-02", running: 282, waiting: 393 },
  { date: "2026-04-03", running: 104, waiting: 97 },
  { date: "2026-04-04", running: 354, waiting: 108 },
  { date: "2026-04-05", running: 267, waiting: 358 },
  { date: "2026-04-06", running: 109, waiting: 319 },
  { date: "2026-04-07", running: 189, waiting: 79 },
  { date: "2026-04-08", running: 124, waiting: 282 },
  { date: "2026-04-09", running: 294, waiting: 95 },
  { date: "2026-04-10", running: 203, waiting: 106 },
  { date: "2026-04-11", running: 362, waiting: 277 },
  { date: "2026-04-12", running: 110, waiting: 349 },
  { date: "2026-04-13", running: 143, waiting: 174 },
  { date: "2026-04-14", running: 402, waiting: 381 },
  { date: "2026-04-15", running: 378, waiting: 91 },
  { date: "2026-04-16", running: 375, waiting: 359 },
  { date: "2026-04-17", running: 283, waiting: 85 },
  { date: "2026-04-18", running: 193, waiting: 83 },
  { date: "2026-04-19", running: 365, waiting: 128 },
  { date: "2026-04-20", running: 228, waiting: 274 },
  { date: "2026-04-21", running: 153, waiting: 336 },
  { date: "2026-04-22", running: 140, waiting: 352 },
  { date: "2026-04-23", running: 237, waiting: 346 },
  { date: "2026-04-24", running: 429, waiting: 152 },
  { date: "2026-04-25", running: 132, waiting: 357 },
  { date: "2026-04-26", running: 372, waiting: 387 },
  { date: "2026-04-27", running: 176, waiting: 250 },
  { date: "2026-04-28", running: 129, waiting: 340 },
  { date: "2026-04-29", running: 444, waiting: 92 },
  { date: "2026-04-30", running: 368, waiting: 90 },
  { date: "2026-05-01", running: 396, waiting: 165 },
  { date: "2026-05-02", running: 334, waiting: 408 },
  { date: "2026-05-03", running: 352, waiting: 278 },
  { date: "2026-05-04", running: 477, waiting: 220 },
  { date: "2026-05-05", running: 318, waiting: 359 },
  { date: "2026-05-06", running: 312, waiting: 245 },
  { date: "2026-05-07", running: 233, waiting: 187 },
  { date: "2026-05-08", running: 172, waiting: 417 },
  { date: "2026-05-09", running: 479, waiting: 184 },
  { date: "2026-05-10", running: 121, waiting: 354 },
  { date: "2026-05-11", running: 233, waiting: 328 },
  { date: "2026-05-12", running: 333, waiting: 235 },
  { date: "2026-05-13", running: 453, waiting: 289 },
  { date: "2026-05-14", running: 227, waiting: 371 },
  { date: "2026-05-15", running: 117, waiting: 120 },
  { date: "2026-05-16", running: 342, waiting: 274 },
  { date: "2026-05-17", running: 164, waiting: 235 },
  { date: "2026-05-18", running: 157, waiting: 310 },
  { date: "2026-05-19", running: 295, waiting: 80 },
  { date: "2026-05-20", running: 422, waiting: 99 },
  { date: "2026-05-21", running: 471, waiting: 345 },
  { date: "2026-05-22", running: 373, waiting: 220 },
  { date: "2026-05-23", running: 254, waiting: 415 },
  { date: "2026-05-24", running: 259, waiting: 364 },
  { date: "2026-05-25", running: 334, waiting: 356 },
  { date: "2026-05-26", running: 313, waiting: 95 },
  { date: "2026-05-27", running: 127, waiting: 198 },
  { date: "2026-05-28", running: 322, waiting: 416 },
  { date: "2026-05-29", running: 420, waiting: 93 },
  { date: "2026-05-30", running: 111, waiting: 419 },
  { date: "2026-05-31", running: 238, waiting: 391 },
  { date: "2026-06-01", running: 375, waiting: 408 },
  { date: "2026-06-02", running: 308, waiting: 205 },
  { date: "2026-06-03", running: 446, waiting: 257 },
  { date: "2026-06-04", running: 422, waiting: 237 },
  { date: "2026-06-05", running: 91, waiting: 296 },
  { date: "2026-06-06", running: 261, waiting: 146 },
  { date: "2026-06-07", running: 392, waiting: 119 },
  { date: "2026-06-08", running: 332, waiting: 90 },
  { date: "2026-06-09", running: 191, waiting: 207 },
  { date: "2026-06-10", running: 146, waiting: 186 },
  { date: "2026-06-11", running: 283, waiting: 260 },
  { date: "2026-06-12", running: 334, waiting: 101 },
  { date: "2026-06-13", running: 165, waiting: 289 },
  { date: "2026-06-14", running: 285, waiting: 341 },
  { date: "2026-06-15", running: 222, waiting: 130 },
  { date: "2026-06-16", running: 300, waiting: 341 },
  { date: "2026-06-17", running: 222, waiting: 272 },
  { date: "2026-06-18", running: 263, waiting: 409 },
  { date: "2026-06-19", running: 274, waiting: 178 },
  { date: "2026-06-20", running: 157, waiting: 102 },
  { date: "2026-06-21", running: 170, waiting: 137 },
  { date: "2026-06-22", running: 198, waiting: 397 },
  { date: "2026-06-23", running: 199, waiting: 66 },
  { date: "2026-06-24", running: 328, waiting: 361 },
  { date: "2026-06-25", running: 173, waiting: 194 },
  { date: "2026-06-26", running: 224, waiting: 62 },
  { date: "2026-06-27", running: 154, waiting: 274 },
  { date: "2026-06-28", running: 353, waiting: 249 },
  { date: "2026-06-29", running: 392, waiting: 349 },
  { date: "2026-06-30", running: 243, waiting: 124 },
]

const chartConfig = {
  running: {
    label: "Running",
    color: "var(--chart-1)",
  },
  waiting: {
    label: "Waiting",
    color: "var(--chart-2)",
  },
} satisfies ChartConfig

const ranges = [
  { label: "Last 3 months", value: "90d" },
  { label: "Last 30 days", value: "30d" },
  { label: "Last 7 days", value: "7d" },
]

export default function ChartAreaInteractive() {
  const [range, setRange] = React.useState("90d")
  const days = range === "30d" ? 30 : range === "7d" ? 7 : 90
  const end = new Date("2026-06-30")
  const start = new Date(end)
  start.setDate(start.getDate() - days)
  const filtered = chartData.filter((item) => new Date(item.date) > start)

  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle>{title}</CardTitle>
        <CardDescription>Sessions running and waiting for approval, per day</CardDescription>
        <CardAction>
          <Select items={ranges} value={range} onValueChange={(value) => setRange(value ?? "90d")}>
            <SelectTrigger className="w-40" aria-label="Range">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ranges.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig} className="aspect-auto h-[250px] w-full">
          <AreaChart data={filtered}>
            <defs>
              <linearGradient id="fill-running" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--color-running)" stopOpacity={0.5} />
                <stop offset="95%" stopColor="var(--color-running)" stopOpacity={0.05} />
              </linearGradient>
              <linearGradient id="fill-waiting" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--color-waiting)" stopOpacity={0.5} />
                <stop offset="95%" stopColor="var(--color-waiting)" stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={32}
              tickFormatter={(value) =>
                new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric" })
              }
            />
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  indicator="dot"
                  labelFormatter={(value) =>
                    new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric" })
                  }
                />
              }
            />
            <Area isAnimationActive={false} dataKey="waiting" type="natural" fill="url(#fill-waiting)" stroke="var(--color-waiting)" stackId="a" />
            <Area isAnimationActive={false} dataKey="running" type="natural" fill="url(#fill-running)" stroke="var(--color-running)" stackId="a" />
            <ChartLegend content={<ChartLegendContent />} />
          </AreaChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
