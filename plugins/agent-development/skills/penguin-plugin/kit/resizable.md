# Resizable

Panels the person resizes by dragging the handle between them, or with the keyboard.

Import from `@prismshadow/penguin-kit`: `ResizableHandle`, `ResizablePanel`, `ResizablePanelGroup`.

## Props

- **ResizableHandle** `withHandle?: boolean`
- **ResizablePanel** `sizing?: "none" | "own" | "share" | "whole"`

## Usage

```tsx
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@prismshadow/penguin-kit"
```

```tsx
<ResizablePanelGroup orientation="horizontal">
  <ResizablePanel>Sessions</ResizablePanel>
  <ResizableHandle />
  <ResizablePanel>Conversation</ResizablePanel>
</ResizablePanelGroup>
```

## Composition

Use the following composition to build a `ResizablePanelGroup`:

```text
ResizablePanelGroup
├── ResizablePanel
├── ResizableHandle
└── ResizablePanel
```

## A whole example

```tsx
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
```
