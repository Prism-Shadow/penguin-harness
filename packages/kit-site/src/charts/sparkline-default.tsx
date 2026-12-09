import { Line, LineChart, YAxis } from "recharts"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ChartContainer,
  type ChartConfig,
} from "@prismshadow/penguin-kit"

export const title = "Sparkline"
export const description = "A small line beside a number, with no axes"

const metrics = [
  { label: "Sessions", value: "1,284", change: "+12%", data: [31, 40, 35, 52, 48, 61, 58, 66, 72, 69, 81, 88] },
  { label: "Tool calls", value: "18.2k", change: "+4%", data: [210, 260, 240, 290, 270, 310, 300, 330, 320, 360, 340, 372] },
  { label: "Approvals", value: "37", change: "−8%", data: [6, 5, 7, 4, 6, 3, 5, 4, 3, 4, 2, 3] },
]

const chartConfig = {
  value: {
    label: "Value",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig

export default function ChartSparkline() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Daily activity</CardTitle>
        <CardDescription>Last 12 days</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {metrics.map((m) => (
          <div key={m.label} className="flex items-center gap-4 py-1.5">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-muted-foreground truncate text-sm">{m.label}</span>
              <span className="text-lg font-semibold tabular-nums">{m.value}</span>
            </div>
            {/* The number is the value; the line only shows its ups and downs, so no axes or tooltip. */}
            <ChartContainer config={chartConfig} className="aspect-auto h-10 w-28 shrink-0" aria-hidden>
              <LineChart data={m.data.map((value, day) => ({ day, value }))} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
                <YAxis hide domain={["dataMin", "dataMax"]} />
                <Line
                  isAnimationActive={false}
                  dataKey="value"
                  type="monotone"
                  stroke="var(--color-value)"
                  strokeWidth={1.5}
                  dot={false}
                />
              </LineChart>
            </ChartContainer>
            <span className="text-muted-foreground w-10 shrink-0 text-right text-sm tabular-nums">{m.change}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
