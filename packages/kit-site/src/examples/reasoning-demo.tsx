"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"

import { Button, Reasoning, ReasoningContent, ReasoningTrigger } from "@prismshadow/penguin-kit"

import { uploadStory, uploadThoughtSeconds } from "../blocks/demo-data"

// The upload-test session (demo-data's uploadStory) finding why its test is flaky.
const thinking = `The upload test fails about one run in ${uploadStory.failsOneIn}, always at the Upload click.

In the failing runs the click comes before the file input has mounted, so no file is attached. Waiting for the file input before the click should fix it.`

const answer = `The test clicked Upload before the file input mounted. It now waits for the input: ${uploadStory.check.runs} runs in a row pass, and the fix is up as #${uploadStory.pr.number}.`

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
      <Reasoning key={run} isStreaming={streaming} duration={run === 0 ? uploadThoughtSeconds : undefined} defaultOpen={run === 0 ? true : undefined}>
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
