"use client"

import * as React from "react"

import {
  Button,
  ElapsedTime,
  Tool,
  ToolAction,
  ToolContent,
  ToolDescription,
  ToolHeader,
  ToolInput,
  ToolOutput,
  ToolTitle,
  Trace,
} from "@prismshadow/penguin-kit"

import { e2eRun, tokenRefresh } from "../blocks/demo-data"

// demo-data's token-refresh run: what it read, and the test command that fails before the fix.
const { reads } = tokenRefresh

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
          <ToolTitle>Read 6 files</ToolTitle>
        </ToolHeader>
        <ToolContent>
          <ul className="text-muted-foreground font-mono text-xs">
            {reads.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
        </ToolContent>
      </Tool>
      <Tool state="output-available">
        <ToolHeader>
          <ToolTitle>
            Edited <code className="font-mono">src/auth/refresh.ts</code>
          </ToolTitle>
          <ToolDescription>+2 −1</ToolDescription>
        </ToolHeader>
        <ToolContent>
          <ToolInput
            input={{
              path: "src/auth/refresh.ts",
              oldText: "expiresAt",
              newText: "expiresAt - 30_000",
            }}
          />
        </ToolContent>
      </Tool>
      {/* A failure opens by itself and carries its first line on the line. */}
      <Tool state="output-error" defaultOpen>
        <ToolHeader>
          <ToolTitle>
            Ran <code className="font-mono">{tokenRefresh.testCommand}</code>
          </ToolTitle>
          <ToolDescription>1 test failed</ToolDescription>
        </ToolHeader>
        <ToolContent>
          <ToolOutput errorText={tokenRefresh.failure} />
        </ToolContent>
      </Tool>
      {/* A slow call shows its time and can be cancelled on its own. */}
      <Tool ref={slow} state={cancelled ? "output-cancelled" : "input-available"}>
        <ToolHeader>
          <ToolTitle>
            {cancelled ? "Cancelled" : "Running"} <code className="font-mono">{e2eRun.command}</code>
          </ToolTitle>
          <ToolDescription>
            {/* e2eRun.elapsed: 4m 12s in */}
            <ElapsedTime running={!cancelled} offset={252_000} />
          </ToolDescription>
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
