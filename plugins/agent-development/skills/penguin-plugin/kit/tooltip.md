# Tooltip

A short label for a control, shown on hover or keyboard focus.

Import from `@prismshadow/penguin-kit`: `Hinted`, `Tooltip`, `TooltipTrigger`, `TooltipContent`, `TooltipProvider`, `useTooltipArea`, `TooltipHints`.

**On an app's page the server has set up `KitProvider`, `TooltipProvider` and `Toaster` already.** Leave them out of yours.

## Props

- **Hinted** `dotted?: boolean`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `hint: string`, `mark: true`
- **Tooltip** `defaultOpen?: boolean`, `open?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `disableHoverablePopup?: boolean`, `trackCursorAxis?: "both" | "none" | "x" | "y"`, `disabled?: boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **TooltipTrigger** `payload?: unknown`, `delay?: number`, `closeOnClick?: boolean`, `closeDelay?: number`, `disabled?: boolean`
- **TooltipContent** `align?: "center" | "end" | "start"`, `anchor?`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`, `collisionAvoidance?: SideFlipMode | SideShiftMode`
- **TooltipProvider** `delay?: number`, `closeDelay?: number`, `timeout?: number`
- **TooltipHints** `resolve: (target: Element) => TooltipHint | null`, `delay?: number`

## Usage

```tsx
import { CopyIcon } from "lucide-react"

import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Tooltip>
  <TooltipTrigger
    render={<Button variant="outline" size="icon" aria-label="Copy chat link" />}
  >
    <CopyIcon />
  </TooltipTrigger>
  <TooltipContent>Copy chat link</TooltipContent>
</Tooltip>
```

## Composition

Use the following composition to build a `Tooltip`:

```text
Tooltip
├── TooltipTrigger
└── TooltipContent
```

## Provider

`TooltipProvider` shares the delay: once one tooltip is open, the next opens at once. Mount it once at the root, as Installation shows.

**The default delay differs from shadcn/ui.** Tooltips wait 500 ms instead of 0, so they don’t flash as the pointer crosses the page. Pass `delay` to change it:

```tsx
import * as React from "react"

import { TooltipProvider } from "@prismshadow/penguin-kit"

export function Providers({ children }: { children: React.ReactNode }) {
  return <TooltipProvider delay={0}>{children}</TooltipProvider>
}
```

## A whole example

```tsx
import { CopyIcon } from "lucide-react"

import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

export function TooltipDemo() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="outline" size="icon" aria-label="Copy chat link" />
        }
      >
        <CopyIcon />
      </TooltipTrigger>
      <TooltipContent>Copy chat link</TooltipContent>
    </Tooltip>
  )
}
```
