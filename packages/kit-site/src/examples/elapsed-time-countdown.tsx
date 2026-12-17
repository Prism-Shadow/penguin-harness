"use client"

import * as React from "react"

import { Button, Countdown } from "@prismshadow/penguin-kit"

import { retryPolicy } from "../blocks/demo-data"

export function ElapsedTimeCountdown() {
  const [retryAt, setRetryAt] = React.useState(() => Date.now() + retryPolicy.seconds * 1000)
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span>
        Connection lost. Retrying in <Countdown to={retryAt} format="short" />
      </span>
      <Button variant="outline" size="sm" onClick={() => setRetryAt(Date.now() + retryPolicy.seconds * 1000)}>
        Retry now
      </Button>
    </div>
  )
}
