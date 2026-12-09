import { TrendingUpIcon } from "lucide-react"
import { Label, PolarGrid, PolarRadiusAxis, RadialBar, RadialBarChart } from "recharts"

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ChartContainer,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

export const title = "Radial Chart - Text"
export const description = "A radial chart with the value in the middle"

const chartData = [{ model: "opus", sessions: 1260, fill: "var(--color-opus)" }]

const chartConfig = {
  sessions: {
    label: "Sessions",
  },
  opus: {
    label: "Opus",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig

export default function ChartRadialText() {
  return (
    <Card>
      <CardHeader className="items-center pb-0 text-center">
        <CardTitle>Radial Chart - Text</CardTitle>
        <CardDescription>Sessions run in the last 6 months</CardDescription>
      </CardHeader>
      <CardContent className="flex-1 pb-0">
        <ChartContainer config={chartConfig} className="mx-auto aspect-square max-h-[250px]">
          <RadialBarChart data={chartData} startAngle={0} endAngle={250} innerRadius={80} outerRadius={110}>
            <PolarGrid
              gridType="circle"
              radialLines={false}
              stroke="none"
              className="first:fill-muted last:fill-background"
              polarRadius={[86, 74]}
            />
            <RadialBar isAnimationActive={false} dataKey="sessions" background cornerRadius={10} />
            <PolarRadiusAxis tick={false} tickLine={false} axisLine={false}>
              <Label
                content={({ viewBox }) => {
                  if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                    return (
                      <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                        <tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-4xl font-semibold">
                          {chartData[0].sessions.toLocaleString()}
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
            </PolarRadiusAxis>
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
