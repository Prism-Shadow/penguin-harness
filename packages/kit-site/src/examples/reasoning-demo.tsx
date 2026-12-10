"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"

import { Button, Reasoning, ReasoningContent, ReasoningTrigger } from "@prismshadow/penguin-kit"

const thinking = `The web app’s dev script runs vite with no --port, so it takes Vite’s default, 5173.

Nothing in vite.config.ts sets server.port either. The error says 5173 is in use: a dev server from an earlier session is probably still running.`

const answer =
  "Port 5173 is still held by a dev server from an earlier session. Stop that one, or start this one with --port 5174."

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
