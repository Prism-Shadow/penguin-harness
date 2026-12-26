"use client"

import * as React from "react"
import { FindBar, FindBarControls, FindBarInput, Markdown, ScrollArea, useFind } from "@prismshadow/penguin-kit"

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
    <>
      <FindBar {...find} aria-label="Find in the log">
        <FindBarInput />
        <FindBarControls />
      </FindBar>
      <ScrollArea aria-label="Log" role="region" className="min-h-0 flex-1">
        <div ref={content} className="p-4">
          <Markdown size="sm">{handbook}</Markdown>
        </div>
      </ScrollArea>
    </>
  )
}
