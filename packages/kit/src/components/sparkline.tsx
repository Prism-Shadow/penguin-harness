import * as React from "react"
import { cn } from "../lib/utils"

const WIDTH = 100
const HEIGHT = 24

/** The line's points in a 100 by 24 box, the lowest value at the bottom and the highest at the top. */
function sparklinePoints(values: readonly number[]) {
  const low = Math.min(...values)
  const span = Math.max(...values) - low
  return values.map((value, i) => {
    const x = values.length > 1 ? (i / (values.length - 1)) * WIDTH : WIDTH / 2
    const y = span > 0 ? HEIGHT - 2 - ((value - low) / span) * (HEIGHT - 4) : HEIGHT / 2
    return `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`
  })
}

/**
 * How one figure moved lately: a line with no axis, under a Stat's value. It fills the width it is
 * given and draws the values against each other, not against zero; for figures to read off, use a
 * Chart. `label` names it for a screen reader.
 */
function Sparkline({
  values,
  label,
  className,
  ...props
}: Omit<React.ComponentProps<"svg">, "values"> & { values: readonly number[]; label: string }) {
  return (
    <svg
      data-slot="sparkline"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      fill="none"
      className={cn("block h-6 w-full text-chart-1", className)}
      {...props}
    >
      <polyline
        points={sparklinePoints(values).join(" ")}
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

export { Sparkline, sparklinePoints }
