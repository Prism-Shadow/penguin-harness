"use client"

import * as React from "react"

import { Button, CopyButton, Field, FieldDescription, FieldLabel, NativeSelect, NativeSelectOption, Status, Truncate } from "@prismshadow/penguin-kit"

const sessionId = "sess_01HZX8M4Q2K9WZ7RTV3B6N"

export function PatternDisabledReason() {
  const [running, setRunning] = React.useState(true)
  return (
    <div className="flex w-full max-w-sm flex-col gap-4 rounded-xl border p-4">
      <div className="flex items-center justify-between gap-2">
        <Status status={running ? "running" : "stopped"} />
        <Button size="sm" variant="outline" onClick={() => setRunning((r) => !r)}>
          {running ? "Stop" : "Resume"}
        </Button>
      </div>
      <Field data-disabled={running || undefined}>
        <FieldLabel htmlFor="session-model">Model</FieldLabel>
        <NativeSelect id="session-model" disabled={running} aria-describedby={running ? "session-model-why" : undefined}>
          <NativeSelectOption>Claude Opus 5.5</NativeSelectOption>
          <NativeSelectOption>Claude Sonnet 5</NativeSelectOption>
        </NativeSelect>
        {running ? <FieldDescription id="session-model-why">Stop the run to change the model.</FieldDescription> : null}
      </Field>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">Session ID</span>
        <span className="flex min-w-0 items-center gap-1">
          <Truncate position="middle" tail={6} className="font-mono text-xs">
            {sessionId}
          </Truncate>
          <CopyButton value={sessionId} size="icon-xs" aria-label="Copy session ID" />
        </span>
      </div>
    </div>
  )
}
