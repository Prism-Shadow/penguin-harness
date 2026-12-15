import { CartesianGrid, Scatter, ScatterChart, XAxis, YAxis } from "recharts"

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

export const title = "Scatter Chart"
export const description = "One series of points on two value axes"

// Each point is a session: its output tokens and how long it ran.
const chartData = [
  [1.2, 14], [2.4, 22], [3.1, 31], [3.8, 29], [4.5, 41], [5.2, 38], [6.0, 52], [6.4, 47],
  [7.1, 61], [7.9, 58], [8.6, 72], [9.3, 69], [10.2, 84], [11.0, 79], [12.4, 96], [13.1, 102],
].map(([tokens, minutes]) => ({ tokens, minutes }))

const chartConfig = {
  minutes: {
    label: "Minutes",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig

export default function ChartScatter() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Session length (min) against output tokens</CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig}>
          <ScatterChart accessibilityLayer margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
            <CartesianGrid />
            <XAxis
              type="number"
              dataKey="tokens"
              name="Output tokens"
              unit="k"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
            />
            <YAxis
              type="number"
              dataKey="minutes"
              name="Minutes"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              // Room for a three-digit tick ('120'), and the plot starts where the 'Multiple' card's does.
              width={48}
            />
            <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel indicator="dot" />} />
            <Scatter isAnimationActive={false} data={chartData} fill="var(--color-minutes)" />
          </ScatterChart>
        </ChartContainer>
      </CardContent>
      <CardFooter className="text-muted-foreground text-sm">16 sessions this week</CardFooter>
    </Card>
  )
}
