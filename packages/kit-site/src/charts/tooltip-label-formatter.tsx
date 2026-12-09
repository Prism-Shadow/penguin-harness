import { TrendingUpIcon } from "lucide-react"
import { Bar, BarChart, XAxis } from "recharts"

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

export const title = "Tooltip - Label Formatter"
export const description = "A tooltip whose label is formatted"

const chartData = [
  { date: "2026-07-15", running: 450, waiting: 300 },
  { date: "2026-07-16", running: 380, waiting: 420 },
  { date: "2026-07-17", running: 520, waiting: 120 },
  { date: "2026-07-18", running: 140, waiting: 550 },
  { date: "2026-07-19", running: 600, waiting: 350 },
  { date: "2026-07-20", running: 480, waiting: 400 },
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

export default function ChartTooltipLabelFormatter() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tooltip - Label Formatter</CardTitle>
        <CardDescription>Running and waiting sessions per day</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig}>
          <BarChart accessibilityLayer data={chartData}>
            <XAxis
              dataKey="date"
              tickLine={false}
              tickMargin={10}
              axisLine={false}
              tickFormatter={(value) => new Date(value).toLocaleDateString("en-US", { weekday: "short" })}
            />
            <Bar isAnimationActive={false} dataKey="running" stackId="a" fill="var(--color-running)" radius={[0, 0, 4, 4]} />
            <Bar isAnimationActive={false} dataKey="waiting" stackId="a" fill="var(--color-waiting)" radius={[4, 4, 0, 0]} />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(value) =>
                    new Date(value).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })
                  }
                />
              }
              cursor={false}
              defaultIndex={1}
            />
          </BarChart>
        </ChartContainer>
      </CardContent>
      <CardFooter className="flex-col items-start gap-1 text-sm">
        <div className="flex items-center gap-2 leading-none font-medium">
          Trending up by 5.2% this month <TrendingUpIcon className="size-4" />
        </div>
        <div className="text-muted-foreground leading-none">January – June 2026</div>
      </CardFooter>
    </Card>
  )
}
