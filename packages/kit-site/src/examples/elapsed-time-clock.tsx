"use client"

import * as React from "react"

import { ElapsedTime } from "@prismshadow/penguin-kit"

export function ElapsedTimeClock() {
  const [start] = React.useState(() => Date.now() - 3_725_000)
  return <ElapsedTime startTime={start} format="clock" className="font-heading text-2xl font-semibold" />
}
