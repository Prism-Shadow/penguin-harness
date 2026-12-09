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

export const title = "Radar Chart - Lines Only"
export const description = "A radar chart drawn as lines, without radial lines"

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

export default function ChartRadarLinesOnly() {
  return (
    <Card>
      <CardHeader className="items-center pb-4 text-center">
        <CardTitle>Radar Chart - Lines Only</CardTitle>
        <CardDescription>Sessions run in the last 6 months</CardDescription>
      </CardHeader>
      <CardContent className="pb-0">
        <ChartContainer config={chartConfig} className="mx-auto aspect-square max-h-[250px]">
          <RadarChart data={chartData}>
            <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="line" />} />
            <PolarAngleAxis dataKey="month" />
            <PolarGrid radialLines={false} />
            <Radar isAnimationActive={false}
              dataKey="sessions"
              fill="var(--color-sessions)"
              fillOpacity={0}
              stroke="var(--color-sessions)"
              strokeWidth={2}
            />
            <Radar isAnimationActive={false}
              dataKey="approvals"
              fill="var(--color-approvals)"
              fillOpacity={0}
              stroke="var(--color-approvals)"
              strokeWidth={2}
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
