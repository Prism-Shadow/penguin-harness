import { TrendingUpIcon } from "lucide-react"
import { CartesianGrid, Line, LineChart, XAxis } from "recharts"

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

export const title = "Line Chart - Multiple"
export const description = "Two series"

const chartData = [
  { month: "January", sessions: 186, approvals: 80 },
  { month: "February", sessions: 305, approvals: 200 },
  { month: "March", sessions: 237, approvals: 120 },
  { month: "April", sessions: 73, approvals: 190 },
  { month: "May", sessions: 209, approvals: 130 },
  { month: "June", sessions: 214, approvals: 140 },
]

const chartConfig = {
  sessions: {
    label: "Sessions",
    color: "var(--chart-1)",
  },
  approvals: {
    label: "Approvals",
    color: "var(--chart-2)",
  },
} satisfies ChartConfig

export default function ChartLineMultiple() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Line Chart - Multiple</CardTitle>
        <CardDescription>Sessions run in the last 6 months</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig}>
          <LineChart accessibilityLayer data={chartData} margin={{ left: 12, right: 12 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="month"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tickFormatter={(value) => value.slice(0, 3)}
            />
            <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
            <Line isAnimationActive={false}
              dataKey="sessions"
              type="natural"
              stroke="var(--color-sessions)"
              strokeWidth={2}
              dot={false}
            />
            <Line isAnimationActive={false}
              dataKey="approvals"
              type="natural"
              stroke="var(--color-approvals)"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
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
