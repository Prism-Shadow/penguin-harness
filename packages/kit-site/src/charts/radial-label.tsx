import { TrendingUpIcon } from "lucide-react"
import { LabelList, RadialBar, RadialBarChart } from "recharts"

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

export const title = "Radial Chart - Label"
export const description = "A radial chart with labels"

const chartData = [
  { model: "opus", sessions: 275, fill: "var(--color-opus)" },
  { model: "sonnet", sessions: 200, fill: "var(--color-sonnet)" },
  { model: "haiku", sessions: 187, fill: "var(--color-haiku)" },
  { model: "local", sessions: 173, fill: "var(--color-local)" },
  { model: "other", sessions: 90, fill: "var(--color-other)" },
]

const chartConfig = {
  sessions: {
    label: "Sessions",
  },
  opus: {
    label: "Opus",
    color: "var(--chart-1)",
  },
  sonnet: {
    label: "Sonnet",
    color: "var(--chart-2)",
  },
  haiku: {
    label: "Haiku",
    color: "var(--chart-3)",
  },
  local: {
    label: "Local",
    color: "var(--chart-4)",
  },
  other: {
    label: "Other",
    color: "var(--chart-5)",
  },
} satisfies ChartConfig

export default function ChartRadialLabel() {
  return (
    <Card>
      <CardHeader className="items-center pb-0 text-center">
        <CardTitle>Radial Chart - Label</CardTitle>
        <CardDescription>Sessions run in the last 6 months</CardDescription>
      </CardHeader>
      <CardContent className="flex-1 pb-0">
        <ChartContainer config={chartConfig} className="mx-auto aspect-square max-h-[250px]">
          <RadialBarChart data={chartData} startAngle={-90} endAngle={380} innerRadius={30} outerRadius={110}>
            <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel nameKey="model" />} />
            <RadialBar isAnimationActive={false} dataKey="sessions" background>
              <LabelList
                position="insideStart"
                dataKey="model"
                className="fill-background capitalize"
                fontSize={11}
              />
            </RadialBar>
          </RadialBarChart>
        </ChartContainer>
      </CardContent>
      <CardFooter className="flex-col gap-1 text-sm">
        <div className="flex items-center gap-2 leading-none font-medium">
          Trending up by 5.2% this month <TrendingUpIcon className="size-4" />
        </div>
        <div className="text-muted-foreground leading-none">Sessions by model, January – June 2026</div>
      </CardFooter>
    </Card>
  )
}
