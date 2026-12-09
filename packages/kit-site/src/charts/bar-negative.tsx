import { TrendingUpIcon } from "lucide-react"
import { Bar, BarChart, CartesianGrid, Cell, LabelList } from "recharts"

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

export const title = "Bar Chart - Negative"
export const description = "Positive and negative values"

const chartData = [
  { month: "January", change: 186 },
  { month: "February", change: 205 },
  { month: "March", change: -207 },
  { month: "April", change: 173 },
  { month: "May", change: -209 },
  { month: "June", change: 214 },
]

const chartConfig = {
  change: {
    label: "Change",
  },
} satisfies ChartConfig

export default function ChartBarNegative() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Change in sessions</CardTitle>
        <CardDescription>Against the month before</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig}>
          <BarChart accessibilityLayer data={chartData}>
            <CartesianGrid vertical={false} />
            <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel hideIndicator />} />
            <Bar isAnimationActive={false} dataKey="change">
              <LabelList position="top" dataKey="month" fillOpacity={1} />
              {chartData.map((item) => (
                <Cell
                  key={item.month}
                  fill={item.change > 0 ? "var(--chart-1)" : "var(--chart-4)"}
                />
              ))}
            </Bar>
          </BarChart>
        </ChartContainer>
      </CardContent>
      <CardFooter className="flex-col items-start gap-1 text-sm">
        <div className="flex items-center gap-2 leading-none font-medium">
          Up 5.2% on last month <TrendingUpIcon className="size-4" />
        </div>
      </CardFooter>
    </Card>
  )
}
