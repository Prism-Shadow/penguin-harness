"use client"

import * as React from "react"
import { FileCodeIcon, GlobeIcon, PlusIcon, TerminalIcon } from "lucide-react"

import {
  Button,
  ChatHeader,
  ChatHeaderContent,
  ChatHeaderTitle,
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

// More panels than the strip can show: the shown tab is scrolled into view and the strip fades
// at the edge it can scroll toward.
const tabs = [
  { value: "terminal", label: "Terminal", icon: TerminalIcon },
  { value: "readme", label: "README.md", icon: FileCodeIcon },
  { value: "field", label: "field.tsx", icon: FileCodeIcon },
  { value: "page", label: "page.tsx", icon: FileCodeIcon },
  { value: "list", label: "session-list.tsx", icon: FileCodeIcon },
  { value: "spec", label: "session-list.spec.ts", icon: FileCodeIcon },
  { value: "lock", label: "pnpm-lock.yaml", icon: FileCodeIcon },
  { value: "preview", label: "localhost:5173", icon: GlobeIcon },
]

export default function DockSide() {
  const [value, setValue] = React.useState("preview")
  return (
    <div className="relative flex h-96 w-full max-w-3xl overflow-hidden rounded-xl border">
      <div className="flex min-w-0 flex-1 flex-col">
        <ChatHeader>
          <ChatHeaderContent>
            <ChatHeaderTitle>Fix flaky e2e in session list</ChatHeaderTitle>
          </ChatHeaderContent>
        </ChatHeader>
        <div className="text-muted-foreground flex-1 p-4 text-sm">
          The agent edited 3 files and is waiting for you to approve a push.
        </div>
      </div>
      <Dock side="right" value={value} onValueChange={setValue}>
        <DockResizeHandle />
        <DockHeader>
          <DockTabList>
            {tabs.map((tab) => (
              <DockTab key={tab.value} value={tab.value}>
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
        <DockSubBar>
          <span className="text-muted-foreground font-mono text-xs">{value}</span>
        </DockSubBar>
        {tabs.map((tab) => (
          <DockContent key={tab.value} value={tab.value} className="px-(--dock-gutter) py-3 font-mono text-xs leading-relaxed">
            <pre>{`$ ${testRun.command}`}</pre>
          </DockContent>
        ))}
      </Dock>
    </div>
  )
}
