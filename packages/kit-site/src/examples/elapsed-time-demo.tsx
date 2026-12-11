"use client"

import * as React from "react"

import { ElapsedTime } from "@prismshadow/penguin-kit"

import { toolTimes } from "../blocks/demo-data"

export function ElapsedTimeDemo() {
  // The Field migration's `pnpm test`, as far as it has got.
  const [start] = React.useState(() => Date.now() - parseFloat(toolTimes.pnpmTest) * 1000)
  return (
    <p className="text-sm">
      Running tests for <ElapsedTime startTime={start} className="text-muted-foreground" />
    </p>
  )
}
