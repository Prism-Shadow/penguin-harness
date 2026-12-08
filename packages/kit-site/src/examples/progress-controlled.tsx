"use client"

import * as React from "react"

import { Progress } from "@prismshadow/penguin-kit"
import { Slider } from "@prismshadow/penguin-kit"

export function ProgressControlled() {
  const [value, setValue] = React.useState(50)

  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <Progress value={value} aria-label="Progress" className="w-full" />
      <Slider
        aria-label="Set progress"
        value={value}
        onValueChange={(value) => setValue(value as number)}
        min={0}
        max={100}
        step={1}
      />
    </div>
  )
}
