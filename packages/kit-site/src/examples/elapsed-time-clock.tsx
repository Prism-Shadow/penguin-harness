"use client"

import * as React from "react"

import { ElapsedTime } from "@prismshadow/penguin-kit"

import { minutesAgo, sessions } from "../blocks/demo-data"

export function ElapsedTimeClock() {
  // How long the Field migration has been running.
  const [start] = React.useState(() => Date.now() - minutesAgo(sessions.migrate) * 60_000)
  return <ElapsedTime startTime={start} format="clock" className="font-heading text-2xl font-semibold" />
}
