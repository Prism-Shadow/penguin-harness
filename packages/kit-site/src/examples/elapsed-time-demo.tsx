"use client"

import * as React from "react"

import { ElapsedTime } from "@prismshadow/penguin-kit"

export function ElapsedTimeDemo() {
  const [start] = React.useState(() => Date.now() - 65_000)
  return (
    <div className="flex items-center gap-2 text-sm">
      Running tests for
      <ElapsedTime startTime={start} className="text-muted-foreground" />
    </div>
  )
}
