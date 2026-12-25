"use client"

import * as React from "react"
import { cn } from "../lib/utils"
import { RadioGroup, RadioGroupItem } from "./radio-group"

/** The nine places, row by row, as CSS writes a position (`object-position`, `background-position`). */
const ALIGNMENTS = [
  "left top",
  "center top",
  "right top",
  "left center",
  "center center",
  "right center",
  "left bottom",
  "center bottom",
  "right bottom",
] as const

type Alignment = (typeof ALIGNMENTS)[number]

/**
 * Where a thing stands in its box: nine points in a square, one of them chosen. One radio group, so
 * it is one tab stop; the left and right arrows go through the points, up and down through the rows.
 */
function AlignmentPicker({
  value,
  onValueChange,
  getLabel,
  className,
  ...props
}: Omit<React.ComponentProps<typeof RadioGroup>, "value" | "defaultValue" | "onValueChange" | "children"> & {
  value: Alignment
  onValueChange: (value: Alignment) => void
  /** Names each point: "Top left". */
  getLabel: (value: Alignment) => string
}) {
  const box = React.useRef<HTMLDivElement>(null)
  const byRow = (event: React.KeyboardEvent) => {
    const rows = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
    if (rows === 0) return
    event.preventDefault()
    event.stopPropagation()
    const at = ALIGNMENTS.indexOf(value) + rows * 3
    const to = ALIGNMENTS[at]
    if (to === undefined || props.disabled) return
    onValueChange(to)
    box.current?.querySelectorAll<HTMLElement>("[role=radio]")[at]?.focus()
  }
  return (
    <div
      ref={box}
      data-slot="alignment-picker"
      onKeyDownCapture={byRow}
      className={cn("w-fit rounded-lg bg-muted p-1", className)}
    >
      <RadioGroup
        value={value}
        onValueChange={(next) => onValueChange(next as Alignment)}
        className="grid-cols-3 gap-0"
        {...props}
      >
        {ALIGNMENTS.map((point) => (
          <label
            key={point}
            data-slot="alignment-picker-point"
            className="group/point relative flex h-6 w-8 items-center justify-center pointer-coarse:h-8"
          >
            <RadioGroupItem
              value={point}
              aria-label={getLabel(point)}
              className="absolute inset-0 aspect-auto size-full rounded-md opacity-0 after:hidden disabled:opacity-0"
            />
            <span
              aria-hidden
              className="size-1.5 rounded-full bg-muted-foreground outline-ring group-hover/point:bg-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-solid peer-focus-visible:outline-offset-4 peer-disabled:opacity-50 peer-data-checked:size-3 peer-data-checked:bg-primary"
            />
          </label>
        ))}
      </RadioGroup>
    </div>
  )
}

export { AlignmentPicker, ALIGNMENTS, type Alignment }
