# Collapsible

Shows and hides one panel under its trigger.

Import from `@prismshadow/penguin-kit`: `Collapsible`, `CollapsibleTrigger`, `CollapsibleContent`.

## Props

- **Collapsible** `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`, `disabled?: boolean`
- **CollapsibleContent** `hiddenUntilFound?: boolean`, `keepMounted?: boolean`

## Usage

```tsx
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Collapsible>
  <CollapsibleTrigger>Chat details</CollapsibleTrigger>
  <CollapsibleContent>
    Ran on build-box-02 with Claude Opus 5.5. Cost $3.71.
  </CollapsibleContent>
</Collapsible>
```

## Composition

Use the following composition to build a `Collapsible`:

```text
Collapsible
├── CollapsibleTrigger
└── CollapsibleContent
```

## A whole example

```tsx
import * as React from "react"
import { ChevronsUpDownIcon } from "lucide-react"

import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@prismshadow/penguin-kit"

export default function CollapsibleDemo() {
  const [isOpen, setIsOpen] = React.useState(false)

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      className="flex w-[350px] flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-4 px-4">
        <h3 className="text-sm font-semibold">Draft release notes for 0.3</h3>
        <CollapsibleTrigger
          render={<Button variant="ghost" size="icon" className="size-8" />}
        >
          <ChevronsUpDownIcon />
          <span className="sr-only">Chat details</span>
        </CollapsibleTrigger>
      </div>
      <div className="flex items-center justify-between rounded-md border px-4 py-2 text-sm">
        <span className="text-muted-foreground">Status</span>
        <span className="font-medium">Finished</span>
      </div>
      <CollapsibleContent className="flex flex-col gap-2">
        <div className="flex items-center justify-between rounded-md border px-4 py-2 text-sm">
          <span className="text-muted-foreground">Model</span>
          <span className="font-medium">Claude Haiku 5.5</span>
        </div>
        <div className="flex items-center justify-between rounded-md border px-4 py-2 text-sm">
          <span className="text-muted-foreground">Machine</span>
          <span className="font-medium">This machine</span>
        </div>
        <div className="flex items-center justify-between rounded-md border px-4 py-2 text-sm">
          <span className="text-muted-foreground">Cost</span>
          <span className="font-medium tabular-nums">$0.05</span>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
```
