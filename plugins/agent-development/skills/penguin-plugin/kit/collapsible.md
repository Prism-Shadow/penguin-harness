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
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"

export default function CollapsibleDemo() {
  const [isOpen, setIsOpen] = React.useState(false)

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      className="flex w-full max-w-sm flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-sm font-semibold">Draft release notes for 0.3</h3>
        <CollapsibleTrigger
          render={<Button variant="ghost" size="icon-sm" />}
        >
          <ChevronsUpDownIcon />
          <span className="sr-only">Chat details</span>
        </CollapsibleTrigger>
      </div>
      <DescriptionList>
        <DescriptionListItem>
          <DescriptionListTerm>Status</DescriptionListTerm>
          <DescriptionListDetails>Finished</DescriptionListDetails>
        </DescriptionListItem>
      </DescriptionList>
      <CollapsibleContent>
        <DescriptionList>
          <DescriptionListItem>
            <DescriptionListTerm>Model</DescriptionListTerm>
            <DescriptionListDetails>Claude Haiku 5.5</DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>Machine</DescriptionListTerm>
            <DescriptionListDetails>This machine</DescriptionListDetails>
          </DescriptionListItem>
          <DescriptionListItem>
            <DescriptionListTerm>Cost</DescriptionListTerm>
            <DescriptionListDetails>$0.05</DescriptionListDetails>
          </DescriptionListItem>
        </DescriptionList>
      </CollapsibleContent>
    </Collapsible>
  )
}
```
