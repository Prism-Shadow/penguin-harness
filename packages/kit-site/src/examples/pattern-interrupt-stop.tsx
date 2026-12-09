"use client"

import * as React from "react"

import {
  Button,
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  Status,
  Tool,
  ToolDescription,
  ToolHeader,
  ToolTitle,
  Trace,
} from "@prismshadow/penguin-kit"

// Stop ends the run at once and keeps what was done; the line it leaves says so, with the two
// things a person does next.
export function PatternInterruptStop() {
  const [running, setRunning] = React.useState(true)

  React.useEffect(() => {
    if (!running) return
    const stop = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRunning(false)
    }
    window.addEventListener("keydown", stop)
    return () => window.removeEventListener("keydown", stop)
  }, [running])

  return (
    <div className="flex w-full max-w-md flex-col gap-3 text-sm">
      <Trace>
        <Tool state="output-available">
          <ToolHeader>
            <ToolTitle>
              Edited <code className="font-mono">src/auth/refresh.ts</code>
            </ToolTitle>
            <ToolDescription>+2 −1</ToolDescription>
          </ToolHeader>
        </Tool>
        {running ? (
          <Tool state="input-available">
            <ToolHeader>
              <ToolTitle>
                Editing <code className="font-mono">src/api/client.ts</code>
              </ToolTitle>
            </ToolHeader>
          </Tool>
        ) : null}
      </Trace>
      {running ? null : (
        <div className="flex flex-col gap-2">
          <Status status="stopped">Stopped. The 1 edit made so far is kept.</Status>
          <div className="flex flex-wrap gap-2 pl-6">
            <Button size="sm" variant="outline" className="rounded-full px-3" onClick={() => setRunning(true)}>
              Continue
            </Button>
            <Button size="sm" variant="outline" className="rounded-full px-3">
              Undo the edit
            </Button>
          </div>
        </div>
      )}
      <PromptInput onSubmit={() => {}}>
        <PromptInputBody>
          <PromptInputTextarea placeholder={running ? "Esc to stop" : "Ask the agent…"} />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools />
          <PromptInputSubmit status={running ? "streaming" : "ready"} onStop={() => setRunning(false)} />
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}
