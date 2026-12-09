import { TrendingUpIcon } from "lucide-react"
import { Label, Pie, PieChart } from "recharts"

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

export const title = "Pie Chart - Donut with Text"
export const description = "A donut chart with the total in the middle"

const chartData = [
  { model: "opus", sessions: 275, fill: "var(--color-opus)" },
  { model: "sonnet", sessions: 200, fill: "var(--color-sonnet)" },
  { model: "haiku", sessions: 187, fill: "var(--color-haiku)" },
  { model: "local", sessions: 173, fill: "var(--color-local)" },
  { model: "other", sessions: 90, fill: "var(--color-other)" },
]

const totalSessions = chartData.reduce((sum, item) => sum + item.sessions, 0)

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

export default function ChartPieDonutText() {
  return (
    <Card>
      <CardHeader className="items-center pb-0 text-center">
        <CardTitle>Pie Chart - Donut with Text</CardTitle>
        <CardDescription>Sessions run in the last 6 months</CardDescription>
      </CardHeader>
      <CardContent className="flex-1 pb-0">
        <ChartContainer config={chartConfig} className="mx-auto aspect-square max-h-[250px]">
          <PieChart>
            <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
            <Pie isAnimationActive={false} data={chartData} dataKey="sessions" nameKey="model" innerRadius={60} strokeWidth={5}>
              <Label
                content={({ viewBox }) => {
                  if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                    return (
                      <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                        <tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-3xl font-semibold">
                          {totalSessions.toLocaleString()}
                        </tspan>
                        <tspan x={viewBox.cx} y={(viewBox.cy || 0) + 24} className="fill-muted-foreground">
                          Sessions
                        </tspan>
                      </text>
                    )
                  }
                  return null
                }}
              />
            </Pie>
          </PieChart>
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
