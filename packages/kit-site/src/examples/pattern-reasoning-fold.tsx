"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"

import { Button, Reasoning, ReasoningContent, ReasoningTrigger } from "@prismshadow/penguin-kit"

const thinking =
  "The test expects 200 after the token expires, so the refresh should run first. The middleware checks the expiry before it refreshes, so an expired token is rejected before it can be renewed."
const answer =
  "The middleware rejects an expired token before it tries to refresh it. Move the refresh above the expiry check."

// Reasoning opens while the thinking streams and folds itself once it ends, so the answer is the
// first thing to read.
export function PatternReasoningFold() {
  const [run, setRun] = React.useState(0)
  const [shown, setShown] = React.useState(thinking.length)
  const streaming = shown < thinking.length

  React.useEffect(() => {
    if (run === 0) return
    setShown(0)
    const id = window.setInterval(() => {
      setShown((n) => {
        if (n >= thinking.length) {
          window.clearInterval(id)
          return n
        }
        return n + 4
      })
    }, 40)
    return () => window.clearInterval(id)
  }, [run])

  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <Reasoning key={run} isStreaming={streaming} duration={run === 0 ? 12 : undefined}>
        <ReasoningTrigger />
        <ReasoningContent>{thinking.slice(0, shown)}</ReasoningContent>
      </Reasoning>
      {streaming ? null : <p className="text-sm text-pretty">{answer}</p>}
      <Button variant="outline" size="sm" className="rounded-full px-3 text-sm" disabled={streaming} onClick={() => setRun((r) => r + 1)}>
        <RotateCcwIcon />
        Replay
      </Button>
    </div>
  )
}
