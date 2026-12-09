"use client"

import * as React from "react"

import { Button, Tool, ToolAction, ToolDescription, ToolHeader, ToolTitle } from "@prismshadow/penguin-kit"

export function ToolActionDemo() {
  const [cancelled, setCancelled] = React.useState(false)
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Tool state={cancelled ? "output-cancelled" : "input-available"}>
        <ToolHeader>
          <ToolTitle>
            {cancelled ? "Cancelled" : "Running"} <code className="font-mono">npm run e2e</code>
          </ToolTitle>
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
