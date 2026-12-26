"use client"

import * as React from "react"

import { AnimatedNumber, Button, formatTokenCount } from "@prismshadow/penguin-kit"

import { weeklyBudget, weekTokens } from "../blocks/demo-data"

// The week so far: $30.62 of the $50 budget (61%), and the tokens behind it.
const start = weeklyBudget.spent / weeklyBudget.limit

export function AnimatedNumberFormat() {
  const [usage, setUsage] = React.useState(start)
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex flex-wrap items-baseline gap-6 text-xl font-semibold">
        <AnimatedNumber value={usage} format={{ style: "percent" }} />
        <AnimatedNumber value={(usage / start) * weekTokens} formatter={formatTokenCount} />
        <AnimatedNumber value={usage * weeklyBudget.limit} format={{ style: "currency", currency: "USD", currencyDisplay: "narrowSymbol" }} />
      </div>
      <Button variant="outline" size="sm" onClick={() => setUsage((u) => (u > 0.9 ? 0.12 : u + 0.17))}>
        Update usage
      </Button>
    </div>
  )
}
