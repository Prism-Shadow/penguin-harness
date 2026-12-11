"use client"

import * as React from "react"
import { FindBar, FindBarControls, FindBarInput, Markdown, useFind } from "@prismshadow/penguin-kit"

const handbook = `## Approvals

Every tool call that changes something waits for an approval: running a command, writing a file, deploying. Reading files does not ask.

## Policies

A policy decides which tool calls ask. The project policy lives in the project config; a session can tighten it but never loosen it.

- **allow**: the tool runs without asking.
- **ask**: the tool waits for an approval.
- **deny**: the tool never runs.

## Budgets

A budget stops a session when its spend reaches the limit. An approval never raises a budget.`

export function FindBarDemo() {
  const content = React.useRef<HTMLDivElement>(null)
  const find = useFind(content)
  const { onQueryChange } = find
  React.useEffect(() => onQueryChange("Budget"), [onQueryChange])

  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <FindBar {...find} aria-label="Find in the log">
        <FindBarInput />
        <FindBarControls />
      </FindBar>
      <div
        ref={content}
        tabIndex={0}
        role="region"
        aria-label="Log"
        className="h-72 overflow-y-auto rounded-xl border p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Markdown size="sm">{handbook}</Markdown>
      </div>
    </div>
  )
}
