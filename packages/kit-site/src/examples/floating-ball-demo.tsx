"use client"

import { SparklesIcon } from "lucide-react"

import { FloatingBall, FloatingBallTrigger } from "@prismshadow/penguin-kit"

export default function FloatingBallDemo() {
  return (
    <div className="bg-background relative h-96 w-full max-w-2xl overflow-hidden rounded-xl border">
      <div className="text-muted-foreground p-4 text-sm">
        Drag it to a side and it stays there.
      </div>
      <FloatingBall>
        <FloatingBallTrigger aria-label="Ask the assistant">
          <SparklesIcon />
        </FloatingBallTrigger>
      </FloatingBall>
    </div>
  )
}
