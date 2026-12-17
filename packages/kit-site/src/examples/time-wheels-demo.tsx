"use client"

import * as React from "react"

import { TimeWheels } from "@prismshadow/penguin-kit"

export default function TimeWheelsDemo() {
  const [time, setTime] = React.useState("14:30")
  return (
    <div className="flex flex-col items-center gap-3">
      <TimeWheels value={time} onValueChange={setTime} hourCycle="h23" className="bg-popover rounded-lg border p-2" />
      <p className="text-muted-foreground text-sm">Value: {time}</p>
    </div>
  )
}
