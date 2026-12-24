# Scroll Area

A scrolling region with a thin scrollbar that looks the same in every browser.

Import from `@prismshadow/penguin-kit`: `ScrollArea`, `ScrollBar`.

## Props

- **ScrollArea** `overflowEdgeThreshold?: Partial<{ xStart: number; xEnd: number; yStart: number; yEnd: number; }> | number`
- **ScrollBar** `orientation?: "horizontal" | "vertical"`, `keepMounted?: boolean`

## Usage

```tsx
import { ScrollArea, ScrollBar } from "@prismshadow/penguin-kit"
```

```tsx
<ScrollArea className="h-[200px] w-[350px] rounded-md border p-4">
  Your scrollable content here.
</ScrollArea>
```

## Composition

Use the following composition to build a `ScrollArea`:

```text
ScrollArea
└── ScrollBar
```

## A whole example

```tsx
import * as React from "react"

import { ScrollArea, Separator } from "@prismshadow/penguin-kit"

// Every session, newest first, as in demo-data's sessionList (the Windows installer one is too long a title here).
const sessions = [
  "Fix the flaky upload test",
  "Bump Vite and fix the build",
  "Fix flaky e2e in session list",
  "Migrate settings forms to Field",
  "Draft release notes for 0.3",
  "Release checklist for 0.3",
  "Audit theme-pack importer",
  "Draft the blog post on prompt caching",
  "Nightly dependency audit",
  "Bump Base UI to 1.6",
  "Answer the Telegram question about proxies",
  "Translate the docs landing page",
  "Profile the trace view",
  "Why is the dock blank on Linux?",
]

export function ScrollAreaDemo() {
  return (
    <ScrollArea className="h-72 w-48 rounded-md border">
      <div className="p-4">
        <h3 className="mb-4 text-sm leading-none font-medium">Chats</h3>
        {sessions.map((session) => (
          <React.Fragment key={session}>
            <div className="text-sm">{session}</div>
            <Separator className="my-2" />
          </React.Fragment>
        ))}
      </div>
    </ScrollArea>
  )
}
```
