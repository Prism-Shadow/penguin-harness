import { Bar, BarChart, CartesianGrid, XAxis } from "recharts"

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

export const title = "Bar Chart"
export const description = "A simple bar chart"

const chartData = [
  { month: "January", sessions: 186 },
  { month: "February", sessions: 305 },
  { month: "March", sessions: 237 },
  { month: "April", sessions: 73 },
  { month: "May", sessions: 209 },
  { month: "June", sessions: 214 },
]

const chartConfig = {
  sessions: {
    label: "Sessions",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig

export default function ChartBarDefault() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sessions per month</CardTitle>
        <CardDescription>Last 6 months</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig}>
          <BarChart accessibilityLayer data={chartData}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="month"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tickFormatter={(value) => value.slice(0, 3)}
            />
            <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
            <Bar isAnimationActive={false} dataKey="sessions" fill="var(--color-sessions)" radius={6} />
          </BarChart>
        </ChartContainer>
      </CardContent>
      <CardFooter className="text-muted-foreground text-sm">Peak in February: 305</CardFooter>
    </Card>
  )
}
