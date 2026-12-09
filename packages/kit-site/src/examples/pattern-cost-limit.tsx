"use client"

import * as React from "react"
import { CirclePauseIcon, TriangleAlertIcon } from "lucide-react"

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@prismshadow/penguin-kit"

// Cost per step, for the demo. A real app reads the usage the model reports after each step.
const stepCost = 0.26

export function PatternCostLimit() {
  const [limit, setLimit] = React.useState(2)
  const [spent, setSpent] = React.useState(0.42)
  const boxRef = React.useRef<HTMLDivElement>(null)
  // The pressed button goes away, so focus moves to the composer.
  const focusComposer = () => requestAnimationFrame(() => boxRef.current?.querySelector("textarea")?.focus())
  const paused = spent >= limit
  const near = !paused && spent / limit >= 0.8

  return (
    <div ref={boxRef} className="flex w-full max-w-md flex-col gap-3 text-sm">
      {paused ? (
        <>
          <Alert>
            <CirclePauseIcon className="text-warning" />
            <AlertTitle>{limit === 2 ? "Paused at your $2.00 limit" : "Paused at your $4.00 limit"}</AlertTitle>
            <AlertDescription>The run paused between steps. Its work so far is kept.</AlertDescription>
          </Alert>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              className="rounded-full px-3"
              onClick={() => {
                setLimit(2)
                setSpent(0.42)
                focusComposer()
              }}
            >
              End here
            </Button>
            {limit === 2 ? (
              <Button
                size="sm"
                className="rounded-full px-3"
                onClick={() => {
                  setLimit(4)
                  focusComposer()
                }}
              >
                Raise to $4.00 and continue
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
      <PromptInput onSubmit={() => setSpent((s) => Math.min(limit, +(s + stepCost).toFixed(2)))}>
        <PromptInputBody>
          <PromptInputTextarea placeholder="Ask the agent…" />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools />
          <span className="text-muted-foreground me-1 flex items-center gap-1.5 text-xs tabular-nums">
            {near ? (
              <TriangleAlertIcon role="img" aria-label="Near the limit" className="text-warning size-3.5" />
            ) : null}
            <span>
              <span className={near ? "text-foreground" : undefined}>${spent.toFixed(2)}</span> / ${limit.toFixed(2)}
            </span>
          </span>
          <PromptInputSubmit disabled={paused} />
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}
