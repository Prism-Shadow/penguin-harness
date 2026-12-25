import * as React from "react"
import { cn } from "../lib/utils"

const point = (radius: number, turn: number) => {
  const a = (turn * Math.PI) / 180
  return `${Math.round((32 + radius * Math.sin(a)) * 100) / 100} ${Math.round((32 - radius * Math.cos(a)) * 100) / 100}`
}

/** Twelve hour marks, the quarters longer. */
const MARKS = Array.from({ length: 12 }, (_, i) => `M${point(i % 3 === 0 ? 22.5 : 25.5, i * 30)}L${point(28, i * 30)}`).join("")

/**
 * A dial that shows a time of day; `second` adds the seconds hand. It draws the time it is handed:
 * what makes it tick is the caller's. `label` says the time to a screen reader. Size it with a
 * `size-*` class.
 */
function ClockFace({
  hour,
  minute,
  second,
  label,
  className,
  ...props
}: React.ComponentProps<"svg"> & { hour: number; minute: number; second?: number; label: string }) {
  const hand = (radius: number, turn: number, tail = 0) => `M${point(-tail, turn)}L${point(radius, turn)}`
  return (
    <svg
      data-slot="clock-face"
      role="img"
      aria-label={label}
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      className={cn("size-16 shrink-0", className)}
      {...props}
    >
      <circle cx={32} cy={32} r={31} strokeWidth={1} className="stroke-border" />
      <path d={MARKS} strokeWidth={1.5} className="stroke-muted-foreground" />
      <path data-hand="hour" d={hand(15, (hour % 12) * 30 + minute / 2)} strokeWidth={3} />
      <path data-hand="minute" d={hand(23, minute * 6 + (second ?? 0) / 10)} strokeWidth={2} />
      {second !== undefined && <path data-hand="second" d={hand(25, second * 6, 6)} strokeWidth={1} className="stroke-ring" />}
      <circle cx={32} cy={32} r={2} fill="currentColor" stroke="none" />
    </svg>
  )
}

export { ClockFace }
