import * as React from "react"

import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@prismshadow/penguin-kit"

export default function ResizableDemo() {
  return (
    <ResizablePanelGroup orientation="horizontal">
      <ResizablePanel defaultSize="50%">
        <Pane>Chats</Pane>
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel defaultSize="50%">
        <ResizablePanelGroup orientation="vertical">
          <ResizablePanel defaultSize="25%">
            <Pane>Conversation</Pane>
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel defaultSize="75%">
            <Pane>Terminal</Pane>
          </ResizablePanel>
        </ResizablePanelGroup>
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}

function Pane({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full items-center justify-center text-sm">{children}</div>
}
