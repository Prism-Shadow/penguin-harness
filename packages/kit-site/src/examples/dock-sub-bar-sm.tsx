"use client"

import * as React from "react"
import { FileCodeIcon, TerminalIcon } from "lucide-react"

import {
  ChangesPath,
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

/** What the tab shows, on the dock's own gutter. */
function Output({ children }: { children: string }) {
  return (
    <pre className="min-h-0 flex-1 overflow-auto px-(--dock-gutter) py-3 font-mono text-xs leading-relaxed">{children}</pre>
  )
}

// A bottom dock: no pane header beside the sub-bar, so it is the compact strip.
export default function DockSubBarSm() {
  const [value, setValue] = React.useState("field")
  return (
    <>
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
            <ChangesPath path="packages/kit/src/components/field.tsx" className="text-muted-foreground text-xs" />
          </DockSubBar>
          <Output>{`export function Field() {}`}</Output>
        </DockContent>
        <DockContent value="terminal" className="flex flex-col overflow-hidden">
          <DockSubBar size="sm">
            <span className="text-muted-foreground font-mono text-xs">zsh</span>
          </DockSubBar>
          <Output>{`$ ${testRun.command}`}</Output>
        </DockContent>
      </Dock>
    </>
  )
}
