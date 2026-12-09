import { TrendingUpIcon } from "lucide-react"
import { Area, AreaChart, CartesianGrid, XAxis } from "recharts"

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

export const title = "Area Chart - Gradient"
export const description = "Areas that fade toward the axis"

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

export default function ChartAreaGradient() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Area Chart - Gradient</CardTitle>
        <CardDescription>Sessions run in the last 6 months</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig}>
          <AreaChart accessibilityLayer data={chartData} margin={{ left: 12, right: 12 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="month"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tickFormatter={(value) => value.slice(0, 3)}
            />
            <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" />} />
            <defs>
              <linearGradient id="fill-sessions" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--color-sessions)" stopOpacity={0.5} />
                <stop offset="95%" stopColor="var(--color-sessions)" stopOpacity={0.05} />
              </linearGradient>
              <linearGradient id="fill-approvals" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--color-approvals)" stopOpacity={0.5} />
                <stop offset="95%" stopColor="var(--color-approvals)" stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <Area isAnimationActive={false}
              dataKey="approvals"
              type="natural"
              fill="url(#fill-approvals)"
              fillOpacity={1}
              stroke="var(--color-approvals)"
              stackId="a"
            />
            <Area isAnimationActive={false}
              dataKey="sessions"
              type="natural"
              fill="url(#fill-sessions)"
              fillOpacity={1}
              stroke="var(--color-sessions)"
              stackId="a"
            />
          </AreaChart>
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
