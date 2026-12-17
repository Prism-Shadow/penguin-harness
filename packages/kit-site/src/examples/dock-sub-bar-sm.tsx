"use client"

import * as React from "react"
import { FileCodeIcon, TerminalIcon } from "lucide-react"

import {
  Dock,
  DockActions,
  DockClose,
  DockContent,
  DockHeader,
  DockResizeHandle,
  DockSubBar,
  DockTab,
  DockTabList,
} from "@prismshadow/penguin-kit"

import { testRun } from "../blocks/demo-data"

// A bottom dock: no pane header beside the sub-bar, so it is the compact strip.
export default function DockSubBarSm() {
  const [value, setValue] = React.useState("field")
  return (
    <div className="flex h-80 w-full max-w-3xl flex-col overflow-hidden rounded-xl border">
      <div className="text-muted-foreground flex-1 p-4 text-sm">
        The agent edited 3 files and is waiting for you to approve a push.
      </div>
      <Dock value={value} onValueChange={setValue}>
        <DockResizeHandle />
        <DockHeader>
          <DockTabList>
            <DockTab value="field">
              <FileCodeIcon />
              field.tsx
            </DockTab>
            <DockTab value="terminal">
              <TerminalIcon />
              Terminal
            </DockTab>
          </DockTabList>
          <DockActions>
            <DockClose />
          </DockActions>
        </DockHeader>
        <DockContent value="field" className="flex flex-col overflow-hidden">
          <DockSubBar size="sm">
            <span className="text-muted-foreground font-mono text-xs">packages/kit/src/components/field.tsx</span>
          </DockSubBar>
          <pre className="min-h-0 flex-1 overflow-auto px-(--dock-gutter) py-3 font-mono text-xs leading-relaxed">{`export function Field() {}`}</pre>
        </DockContent>
        <DockContent value="terminal" className="flex flex-col overflow-hidden">
          <DockSubBar size="sm">
            <span className="text-muted-foreground font-mono text-xs">zsh</span>
          </DockSubBar>
          <pre className="min-h-0 flex-1 overflow-auto px-(--dock-gutter) py-3 font-mono text-xs leading-relaxed">{`$ ${testRun.command}`}</pre>
        </DockContent>
      </Dock>
    </div>
  )
}
