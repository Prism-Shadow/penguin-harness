"use client"

import * as React from "react"

import { Button, Tool, ToolAction, ToolDescription, ToolHeader, ToolTitle } from "@prismshadow/penguin-kit"

import { e2eRun } from "../blocks/demo-data"

export function ToolActionDemo() {
  const [cancelled, setCancelled] = React.useState(false)
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Tool state={cancelled ? "output-cancelled" : "input-available"}>
        <ToolHeader>
          <ToolTitle>
            {/* On a phone the status icon says it; the command is the fact that must fit. */}
            <span className="max-sm:sr-only">{cancelled ? "Cancelled" : "Running"} </span>
            <code className="font-mono">{e2eRun.command}</code>
          </ToolTitle>
          {/* e2eRun.elapsed, written out for the Chinese */}
          <ToolDescription>4m 12s</ToolDescription>
          {cancelled ? null : (
            <ToolAction>
              <Button size="xs" variant="outline" onClick={() => setCancelled(true)}>
                Cancel
              </Button>
            </ToolAction>
          )}
        </ToolHeader>
      </Tool>
      {cancelled ? (
        <Button size="xs" variant="ghost" className="self-start" onClick={() => setCancelled(false)}>
          Reset
        </Button>
      ) : null}
    </div>
  )
}
