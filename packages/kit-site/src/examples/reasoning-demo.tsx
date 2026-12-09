"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"

import { Button, Reasoning, ReasoningContent, ReasoningTrigger } from "@prismshadow/penguin-kit"

const thinking = `The dev script runs next dev with no flags, so the port comes from the environment.

Nothing in .env or package.json sets PORT, so it falls back to 3000. The error says 3000 is in use: another dev server is probably still running from an earlier session.`

const answer =
  "Port 3000 is still held by a dev server from an earlier session. Stop that one, or start this one on another port with PORT=3001."

export function ReasoningDemo() {
  // Run 0 is the settled message: the thinking finished, open, with the answer under it. Replay
  // streams it again; then it folds itself a second after the thinking ends.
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
    <div className="flex w-full max-w-md flex-col items-start gap-4">
      <Reasoning key={run} isStreaming={streaming} duration={run === 0 ? 4 : undefined} defaultOpen={run === 0 ? true : undefined}>
        <ReasoningTrigger />
        <ReasoningContent>{thinking.slice(0, shown)}</ReasoningContent>
      </Reasoning>
      {streaming ? null : <p className="text-sm text-pretty">{answer}</p>}
      <Button
        variant="outline"
        size="sm"
        className="rounded-full px-3 text-sm"
        disabled={streaming}
        onClick={() => setRun((r) => r + 1)}
      >
        <RotateCcwIcon />
        Replay
      </Button>
    </div>
  )
}
