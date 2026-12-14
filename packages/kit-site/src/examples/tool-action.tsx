"use client"

import * as React from "react"

import {
  Button,
  Tool,
  ToolAction,
  ToolHeader,
  ToolMeta,
  ToolTarget,
  ToolTitle,
} from "@prismshadow/penguin-kit"

import { e2eRun } from "../blocks/demo-data"

export function ToolActionDemo() {
  const [cancelled, setCancelled] = React.useState(false)
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Tool state={cancelled ? "output-cancelled" : "input-available"}>
        <ToolHeader>
          <ToolTitle>{cancelled ? "Cancelled" : "Running"}</ToolTitle>
          <ToolTarget code>{e2eRun.command}</ToolTarget>
          {/* e2eRun.elapsed, written out for the Chinese */}
          <ToolMeta>4m 12s</ToolMeta>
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
