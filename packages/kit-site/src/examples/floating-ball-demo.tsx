"use client"

import { SparklesIcon } from "lucide-react"

import { FloatingBall, FloatingBallTrigger } from "@prismshadow/penguin-kit"

export default function FloatingBallDemo() {
  return (
    <>
      <div className="text-muted-foreground p-4 text-sm">
        Drag it to a side and it stays there.
      </div>
      <FloatingBall>
        <FloatingBallTrigger aria-label="Ask the agent">
          <SparklesIcon />
        </FloatingBallTrigger>
      </FloatingBall>
    </>
  )
}
