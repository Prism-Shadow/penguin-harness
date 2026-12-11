import { LabelList, RadialBar, RadialBarChart } from "recharts"

import {
  Card,
  CardContent,
  CardDescription,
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

/**
 * Each label takes the ink that reads on its own ring (WCAG 1.4.3, 4.5:1). The ramp flips in dark
 * mode, so the page background reads on the rings that are dark in light mode and light in dark
 * mode, the foreground on the opposite ones, and chart-3, mid-tone in both, takes the dark one.
 */
const labelTones = [
  { models: ["opus", "local"], className: "fill-background" },
  { models: ["sonnet", "other"], className: "fill-foreground" },
  { models: ["haiku"], className: "fill-foreground dark:fill-background" },
]

export default function ChartRadialLabel() {
  return (
    <Card>
      <CardHeader className="items-center pb-0 text-center">
        <CardTitle>Sessions by model</CardTitle>
        <CardDescription>Last 6 months</CardDescription>
      </CardHeader>
      <CardContent className="flex-1 pb-0">
        <ChartContainer config={chartConfig} className="mx-auto aspect-square max-h-[250px]">
          <RadialBarChart data={chartData} startAngle={-90} endAngle={380} innerRadius={30} outerRadius={110}>
            <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel nameKey="model" />} />
            <RadialBar isAnimationActive={false} dataKey="sessions" background>
              {labelTones.map((tone) => (
                <LabelList
                  key={tone.className}
                  position="insideStart"
                  dataKey="model"
                  formatter={(value) =>
                    tone.models.includes(value as string) ? chartConfig[value as keyof typeof chartConfig]?.label : ""
                  }
                  className={tone.className}
                  fontSize={11}
                />
              ))}
            </RadialBar>
          </RadialBarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
