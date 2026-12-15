"use client"

import * as React from "react"

import {
  Button,
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  StatusIcon,
  Tool,
  ToolHeader,
  ToolMeta,
  ToolTarget,
  ToolTitle,
  Trace,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

// demo-data's token-refresh run: refresh.ts is edited, client.ts is being edited when the run stops.
const [refresh, client] = tokenRefresh.files

// Stop ends the run at once and keeps what was done; the line it leaves says so, with the two
// things a person does next.
export function PatternInterruptStop() {
  const [running, setRunning] = React.useState(true)
  const boxRef = React.useRef<HTMLDivElement>(null)

  // Esc stops the run while the focus is in the conversation. An app listens on its chat pane; this
  // demo listens on its own box so Esc elsewhere on the page is left alone.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (running && event.key === "Escape") setRunning(false)
  }

  return (
    <div ref={boxRef} className="flex w-full max-w-md flex-col gap-3 text-sm" onKeyDown={onKeyDown}>
      <Trace>
        <Tool state="output-available">
          <ToolHeader>
            <ToolTitle>Edited</ToolTitle>
            <ToolTarget code>{refresh.path}</ToolTarget>
            <ToolMeta>{`+${refresh.added} −${refresh.removed}`}</ToolMeta>
          </ToolHeader>
        </Tool>
        {running ? (
          <Tool state="input-available">
            <ToolHeader>
              <ToolTitle>Editing</ToolTitle>
              <ToolTarget code>{client.path}</ToolTarget>
            </ToolHeader>
          </Tool>
        ) : null}
        {/* The live region stays mounted, so the stop line is announced when it appears. Its
            icon and text share the tool rows' left edges. */}
        <div role="status">
          {running ? null : (
            <TraceLine>
              <TraceIcon>
                <StatusIcon status="stopped" />
              </TraceIcon>
              <TraceTitle className="text-foreground break-keep whitespace-normal text-pretty">
                Stopped. The edit made so far is kept.
              </TraceTitle>
            </TraceLine>
          )}
        </div>
      </Trace>
      {running ? null : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2 pl-6">
            <Button
              size="sm"
              variant="outline"
              className="rounded-full px-3"
              onClick={() => {
                setRunning(true)
                // The pressed button goes away, so focus moves to the composer.
                requestAnimationFrame(() => boxRef.current?.querySelector("textarea")?.focus())
              }}
            >
              Continue
            </Button>
            <Button size="sm" variant="outline" className="rounded-full px-3">
              Undo the edit
            </Button>
          </div>
        </div>
      )}
      <PromptInput onSubmit={() => {}}>
        <PromptInputBody>
          <PromptInputTextarea placeholder={running ? "Esc to stop" : "Ask the agent…"} />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools />
          <PromptInputSubmit status={running ? "streaming" : "ready"} onStop={() => setRunning(false)} />
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}
