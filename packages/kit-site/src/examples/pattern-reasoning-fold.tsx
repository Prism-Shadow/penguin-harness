"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"

import { Button, Reasoning, ReasoningContent, ReasoningTrigger } from "@prismshadow/penguin-kit"

const thinking =
  "The test expects a refresh 30 s before expiry and sees none. scheduleRefresh waits for expiresAt, so the first request after it fails with 401."
const answer =
  "The refresh starts only when the token expires. Start it 30 seconds early."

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
