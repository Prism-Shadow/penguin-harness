"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"

import { Button, Reasoning, ReasoningContent, ReasoningTrigger } from "@prismshadow/penguin-kit"

const thinking = `The dev script runs next dev with no flags, so the port comes from the environment.

Nothing in .env or package.json sets PORT, so it falls back to 3000. The error says 3000 is in use: another dev server is probably still running from an earlier session.`

export function ReasoningDemo() {
  const [run, setRun] = React.useState(0)
  const [shown, setShown] = React.useState(0)
  const streaming = shown < thinking.length

  React.useEffect(() => {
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
    <div className="flex w-full max-w-md flex-col items-start gap-4">
      <Reasoning key={run} isStreaming={streaming}>
        <ReasoningTrigger />
        <ReasoningContent>{thinking.slice(0, shown)}</ReasoningContent>
      </Reasoning>
      <Button variant="outline" size="sm" onClick={() => setRun((r) => r + 1)}>
        <RotateCcwIcon />
        Think again
      </Button>
    </div>
  )
}
