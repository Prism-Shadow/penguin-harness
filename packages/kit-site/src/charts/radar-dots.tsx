import { TrendingUpIcon } from "lucide-react"
import { PolarAngleAxis, PolarGrid, Radar, RadarChart } from "recharts"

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

export const title = "Radar Chart - Dots"
export const description = "A radar chart with a dot per point"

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

export default function ChartRadarDots() {
  return (
    <Card>
      <CardHeader className="items-center pb-4 text-center">
        <CardTitle>Radar Chart - Dots</CardTitle>
        <CardDescription>Sessions run in the last 6 months</CardDescription>
      </CardHeader>
      <CardContent className="pb-0">
        <ChartContainer config={chartConfig} className="mx-auto aspect-square max-h-[250px]">
          <RadarChart data={chartData}>
            <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
            <PolarAngleAxis dataKey="month" />
            <PolarGrid />
            <Radar isAnimationActive={false}
              dataKey="sessions"
              fill="var(--color-sessions)"
              fillOpacity={0.6}
              dot={{ r: 4, fillOpacity: 1 }}
            />
          </RadarChart>
        </ChartContainer>
      </CardContent>
      <CardFooter className="flex-col gap-1 text-sm">
        <div className="flex items-center gap-2 leading-none font-medium">
          Trending up by 5.2% this month <TrendingUpIcon className="size-4" />
        </div>
        <div className="text-muted-foreground leading-none">January – June 2026</div>
      </CardFooter>
    </Card>
  )
}
