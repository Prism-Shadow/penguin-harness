"use client"

import * as React from "react"

import {
  Button,
  ElapsedTime,
  Tool,
  ToolAction,
  ToolContent,
  ToolHeader,
  ToolMeta,
  ToolOutput,
  ToolTarget,
  ToolTitle,
  Trace,
  TraceLine,
  TraceTarget,
} from "@prismshadow/penguin-kit"

import { e2eRun, tokenRefresh } from "../blocks/demo-data"

// demo-data's token-refresh run: what it read, the edit, and the test command that fails before the fix.
const { reads, files } = tokenRefresh
const [refresh] = files

// Each line reads verb, target, meta: the verb in the UI face, the path or command in the code face
// (it takes the free space and is the part that truncates), and the figure or duration at the end.
export function PatternToolCalls() {
  const [cancelled, setCancelled] = React.useState(false)
  const slow = React.useRef<HTMLDivElement>(null)
  // Cancel goes away once used, so the focus moves to the call's own line, which now says Cancelled.
  const cancel = () => {
    setCancelled(true)
    requestAnimationFrame(() => slow.current?.querySelector("button")?.focus())
  }
  return (
    <Trace className="w-full max-w-md">
      {/* Reads in a row fold into one line; it opens to the list. */}
      <Tool state="output-available">
        <ToolHeader>
          <ToolTitle>{`Read ${reads.length} files`}</ToolTitle>
          <ToolMeta>
            <ElapsedTime offset={520} running={false} />
          </ToolMeta>
        </ToolHeader>
        <ToolContent>
          <Trace>
            {reads.map((path) => (
              <TraceLine key={path}>
                <TraceTarget code>{path}</TraceTarget>
              </TraceLine>
            ))}
          </Trace>
        </ToolContent>
      </Tool>
      <Tool state="output-available">
        <ToolHeader>
          <ToolTitle>Edited</ToolTitle>
          <ToolTarget code>{refresh.path}</ToolTarget>
          <ToolMeta>{`+${refresh.added} −${refresh.removed}`}</ToolMeta>
        </ToolHeader>
      </Tool>
      {/* A failure opens by itself; its output sits under the kit's Failed label. */}
      <Tool state="output-error" defaultOpen>
        <ToolHeader>
          <ToolTitle className="max-sm:sr-only">Ran</ToolTitle>
          <ToolTarget code>{tokenRefresh.testCommand}</ToolTarget>
          <ToolMeta>1 failed</ToolMeta>
        </ToolHeader>
        <ToolContent>
          <ToolOutput errorText={tokenRefresh.failure} />
        </ToolContent>
      </Tool>
      {/* A slow call shows its time and can be cancelled on its own. */}
      <Tool ref={slow} state={cancelled ? "output-cancelled" : "input-available"}>
        <ToolHeader>
          <ToolTitle className="max-sm:sr-only">{cancelled ? "Cancelled" : "Running"}</ToolTitle>
          <ToolTarget code>{e2eRun.command}</ToolTarget>
          <ToolMeta>
            {/* e2eRun.elapsed: 4m 12s in */}
            <ElapsedTime running={!cancelled} offset={252_000} />
          </ToolMeta>
          {cancelled ? null : (
            <ToolAction>
              <Button size="xs" variant="outline" onClick={cancel}>
                Cancel
              </Button>
            </ToolAction>
          )}
        </ToolHeader>
      </Tool>
    </Trace>
  )
}
