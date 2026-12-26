"use client"

import * as React from "react"

import { AnimatedNumber, Button } from "@prismshadow/penguin-kit"

export function MotionNumber() {
  const [tokens, setTokens] = React.useState(48210)
  return (
    <div className="flex flex-col items-center gap-4">
      <AnimatedNumber value={tokens} className="font-heading text-3xl font-semibold" data-motion-target />
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" onClick={() => setTokens((v) => v + 1200)} data-motion-action="add">
          Add 1,200
        </Button>
        <Button variant="outline" size="sm" onClick={() => setTokens((v) => v + 25000)} data-motion-action="jump">
          Add 25,000
        </Button>
        <Button variant="outline" size="sm" onClick={() => setTokens(0)} data-motion-action="reset">
          Reset
        </Button>
      </div>
    </div>
  )
}
