import { CartesianGrid, Scatter, ScatterChart, XAxis, YAxis } from "recharts"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

export const title = "Scatter Chart - Multiple"
export const description = "Two series of points with a legend"

// Each point is a request: its prompt size and the time to its first token.
const fast = [
  [2, 0.31], [4, 0.36], [6, 0.38], [9, 0.45], [12, 0.49], [16, 0.57], [20, 0.62], [25, 0.71], [31, 0.8], [38, 0.92],
].map(([prompt, latency]) => ({ prompt, latency }))
const large = [
  [3, 0.62], [5, 0.7], [8, 0.78], [11, 0.86], [15, 0.97], [19, 1.08], [24, 1.21], [29, 1.33], [35, 1.49], [40, 1.62],
].map(([prompt, latency]) => ({ prompt, latency }))

const chartConfig = {
  fast: {
    label: "Fast model",
    color: "var(--chart-1)",
  },
  large: {
    label: "Large model",
    color: "var(--chart-3)",
  },
} satisfies ChartConfig

export default function ChartScatterMultiple() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Scatter Chart - Multiple</CardTitle>
        <CardDescription>Time to first token against prompt size</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig}>
          <ScatterChart accessibilityLayer margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
            <CartesianGrid />
            <XAxis type="number" dataKey="prompt" name="Prompt" unit="k" tickLine={false} axisLine={false} tickMargin={8} />
            <YAxis
              type="number"
              dataKey="latency"
              name="Seconds"
              unit="s"
              domain={[0, 2]}
              ticks={[0, 0.5, 1, 1.5, 2]}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              width={48}
            />
            <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
            <Scatter isAnimationActive={false} name="fast" data={fast} fill="var(--color-fast)" />
            <Scatter isAnimationActive={false} name="large" data={large} fill="var(--color-large)" />
            <ChartLegend content={<ChartLegendContent />} />
          </ScatterChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
