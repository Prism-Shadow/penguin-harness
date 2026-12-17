"use client"

import * as React from "react"
import { FileCodeIcon, GlobeIcon, PanelBottomIcon, PlusIcon, TerminalIcon } from "lucide-react"

import {
  Button,
  Dock,
  DockActions,
  DockClose,
  DockContent,
  DockHeader,
  DockResizeHandle,
  DockTab,
  DockTabList,
  Toggle,
} from "@prismshadow/penguin-kit"

import { testRun } from "../blocks/demo-data"

const initialTabs = [
  { value: "terminal", label: "Terminal", icon: TerminalIcon },
  { value: "readme", label: "README.md", icon: FileCodeIcon },
  { value: "preview", label: "localhost:5173", icon: GlobeIcon },
]

export default function DockDemo() {
  const [open, setOpen] = React.useState(true)
  const [tabs, setTabs] = React.useState(initialTabs)
  const [value, setValue] = React.useState("terminal")

  function close(tab: string) {
    const rest = tabs.filter((t) => t.value !== tab)
    setTabs(rest)
    if (value === tab && rest[0]) setValue(rest[0].value)
    if (rest.length === 0) setOpen(false)
  }

  return (
    <div className="flex h-96 w-full max-w-3xl flex-col overflow-hidden rounded-xl border">
      <div className="flex items-center justify-between border-b px-3 py-2">
        <span className="text-sm font-medium">Fix flaky e2e in session list</span>
        <Toggle
          size="sm"
          aria-label="Bottom panel"
          pressed={open}
          onPressedChange={(pressed) => {
            if (pressed && tabs.length === 0) setTabs(initialTabs)
            setOpen(pressed)
          }}
        >
          <PanelBottomIcon />
        </Toggle>
      </div>
      <div className="text-muted-foreground flex-1 p-4 text-sm">
        The agent edited 3 files and is waiting for you to approve a push.
      </div>
      <Dock open={open} onOpenChange={setOpen} value={value} onValueChange={setValue}>
        <DockResizeHandle />
        <DockHeader>
          <DockTabList>
            {tabs.map((tab) => (
              <DockTab key={tab.value} value={tab.value} onClose={() => close(tab.value)}>
                <tab.icon />
                {tab.label}
              </DockTab>
            ))}
          </DockTabList>
          <DockActions>
            <Button variant="ghost" size="icon-sm" aria-label="New terminal">
              <PlusIcon />
            </Button>
            <DockClose />
          </DockActions>
        </DockHeader>
        <DockContent value="terminal" className="px-(--dock-gutter) py-3 font-mono text-xs leading-relaxed">
          <pre>{`$ ${testRun.command}\n✓ ${testRun.passed} passed\n✓ ${testRun.skipped} skipped\nDone in ${testRun.seconds}s`}</pre>
        </DockContent>
        <DockContent value="readme" className="px-(--dock-gutter) py-3 text-sm">
          # penguin-harness
        </DockContent>
        <DockContent value="preview" className="text-muted-foreground px-(--dock-gutter) py-3 text-sm">
          The dev server is running on port 5173.
        </DockContent>
      </Dock>
    </div>
  )
}
