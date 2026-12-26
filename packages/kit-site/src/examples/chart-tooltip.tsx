"use client"

import { Bar, BarChart, XAxis } from "recharts"

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@prismshadow/penguin-kit"

import { dailyTokensK } from "../blocks/demo-data"

const config = {
  input: { label: "Input", color: "var(--kind-1)" },
  output: { label: "Output", color: "var(--kind-2)" },
} satisfies ChartConfig

const days = dailyTokensK.slice(-3).map(({ input, output }, i) => ({ day: `June ${28 + i}`, input, output }))

const thousands = (value: unknown) => `${value}K`

const looks = [
  { caption: "Label and dots", content: <ChartTooltipContent valueFormatter={thousands} /> },
  { caption: "Dashes, no label", content: <ChartTooltipContent indicator="dashed" hideLabel valueFormatter={thousands} /> },
  { caption: "Lines", content: <ChartTooltipContent indicator="line" valueFormatter={thousands} /> },
  { caption: "No indicator", content: <ChartTooltipContent hideIndicator valueFormatter={thousands} /> },
]

/** The tooltip's looks, each kept open on the last day. */
export function ChartTooltipDemo() {
  return (
    <div className="grid w-full max-w-md grid-cols-1 gap-6 sm:grid-cols-2">
      {looks.map(({ caption, content }) => (
        <figure key={caption} className="flex flex-col gap-2">
          <ChartContainer config={config} className="aspect-auto h-32 w-full">
            <BarChart accessibilityLayer data={days}>
              <XAxis dataKey="day" hide />
              <Bar isAnimationActive={false} dataKey="input" fill="var(--color-input)" radius={4} />
              <Bar isAnimationActive={false} dataKey="output" fill="var(--color-output)" radius={4} />
              <ChartTooltip active defaultIndex={1} cursor={false} content={content} />
            </BarChart>
          </ChartContainer>
          <figcaption className="text-muted-foreground text-center text-xs">{caption}</figcaption>
        </figure>
      ))}
    </div>
  )
}
