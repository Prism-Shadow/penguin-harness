"use client"

import * as React from "react"

import {
  Segmented,
  SegmentedItem,
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
  ToolTitle,
  type ToolState,
} from "@prismshadow/penguin-kit"

const states: { value: ToolState; label: string; title: string }[] = [
  { value: "approval-requested", label: "Waiting", title: "Run pnpm test" },
  { value: "approval-responded", label: "Running", title: "Running pnpm test" },
  { value: "output-available", label: "Done", title: "Ran pnpm test" },
  { value: "output-error", label: "Failed", title: "Failed to run pnpm test" },
]

export function PatternHowToStates() {
  const [state, setState] = React.useState<ToolState>("output-available")
  const current = states.find((s) => s.value === state) ?? states[2]
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <Segmented
        value={state}
        onValueChange={(v) => setState(v as ToolState)}
        aria-label="Example state"
        className="self-start"
        size="sm"
      >
        {states.map((s) => (
          <SegmentedItem key={s.value} value={s.value}>
            {s.label}
          </SegmentedItem>
        ))}
      </Segmented>
      <Tool state={state} defaultOpen>
        <ToolHeader>
          <ToolTitle>{current.title}</ToolTitle>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "pnpm test" }} />
          {state === "output-available" && <ToolOutput output="42 passed in 3.1s" />}
          {state === "output-error" && <ToolOutput errorText="2 failed: test/session.test.ts" />}
        </ToolContent>
      </Tool>
    </div>
  )
}
