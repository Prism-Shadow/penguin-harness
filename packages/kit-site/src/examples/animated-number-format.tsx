"use client"

import * as React from "react"

import { AnimatedNumber, Button } from "@prismshadow/penguin-kit"

export function AnimatedNumberFormat() {
  const [usage, setUsage] = React.useState(0.42)
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex flex-wrap items-baseline gap-6 text-xl font-semibold">
        <AnimatedNumber value={usage} format={{ style: "percent" }} />
        <AnimatedNumber value={usage * 2_000_000} format={{ notation: "compact" }} />
        <AnimatedNumber value={usage * 50} format={{ style: "currency", currency: "USD" }} />
      </div>
      <Button variant="outline" size="sm" onClick={() => setUsage((u) => (u > 0.9 ? 0.12 : u + 0.17))}>
        Update usage
      </Button>
    </div>
  )
}
