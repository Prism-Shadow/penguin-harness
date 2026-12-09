"use client"

import * as React from "react"
import { SparklesIcon } from "lucide-react"

import { FloatingBall, FloatingBallTrigger } from "@prismshadow/penguin-kit"

export default function FloatingBallDemo() {
  const [opened, setOpened] = React.useState(0)
  return (
    <div className="bg-background relative h-96 w-full max-w-2xl overflow-hidden rounded-xl border">
      <div className="text-muted-foreground p-4 text-sm">
        Drag the ball to either side, drop it on an edge to tuck it away, or press its ×.
        {opened > 0 && <p className="text-foreground mt-2">
            Opened the assistant {opened === 1 ? "once" : `${opened} times`}.
          </p>}
      </div>
      <FloatingBall>
        <FloatingBallTrigger aria-label="Ask the assistant" onClick={() => setOpened((n) => n + 1)}>
          <SparklesIcon />
        </FloatingBallTrigger>
      </FloatingBall>
    </div>
  )
}
