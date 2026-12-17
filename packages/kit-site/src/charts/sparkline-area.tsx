import { Area, AreaChart, YAxis } from "recharts"

import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ChartContainer,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

export const title = "Sparkline - Area"
export const description = "A filled sparkline that runs to the card’s edges"

const chartData = [12, 18, 15, 22, 19, 27, 24, 31, 29, 36, 33, 41, 38, 46].map((spend, day) => ({ day, spend }))

const chartConfig = {
  spend: {
    label: "Spend",
    color: "var(--chart-2)",
  },
} satisfies ChartConfig

export default function ChartSparklineArea() {
  return (
    <Card className="gap-0 overflow-hidden pb-0">
      <CardHeader>
        <CardDescription>Model spend this week</CardDescription>
        <CardTitle className="text-2xl tabular-nums">$46.20</CardTitle>
      </CardHeader>
      <ChartContainer config={chartConfig} className="aspect-auto h-20 w-full" aria-hidden>
        <AreaChart data={chartData} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
          <YAxis hide domain={[0, "dataMax"]} />
          <Area
            isAnimationActive={false}
            dataKey="spend"
            type="monotone"
            stroke="var(--color-spend)"
            strokeWidth={1.5}
            fill="var(--color-spend)"
            fillOpacity={0.15}
            dot={false}
          />
        </AreaChart>
      </ChartContainer>
      <CardFooter className="text-muted-foreground border-t py-3 text-sm">Up $8.10 on last week</CardFooter>
    </Card>
  )
}
