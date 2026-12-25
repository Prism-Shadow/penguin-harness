# Sheet

A panel that slides in from an edge, for detail or settings beside the page.

Import from `@prismshadow/penguin-kit`: `Sheet`, `SheetTrigger`, `SheetClose`, `SheetContent`, `SheetHeader`, `SheetBody`, `SheetFooter`, `SheetTitle`, `SheetDescription`.

## Props

- **Sheet** `open?: boolean`, `defaultOpen?: boolean`, `modal?: "trap-focus" | boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `disablePointerDismissal?: boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **SheetTrigger** `payload?: unknown`, `id?: string`
- **SheetContent** `initialFocus?`, `finalFocus?`, `side?: "bottom" | "left" | "right" | "top"`, `showCloseButton?: boolean`

## Usage

```tsx
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Sheet>
  <SheetTrigger>Edit agent</SheetTrigger>
  <SheetContent>
    <SheetHeader>
      <SheetTitle>Edit agent</SheetTitle>
      <SheetDescription>Changes apply to the next session.</SheetDescription>
    </SheetHeader>
  </SheetContent>
</Sheet>
```

## Composition

Use the following composition to build a `Sheet`:

```text
Sheet
├── SheetTrigger
└── SheetContent
    ├── SheetHeader
    │   ├── SheetTitle
    │   └── SheetDescription
    ├── SheetBody
    └── SheetFooter
```

A sheet is docked to its edge: flush with it, square, with a hairline on the side that meets the page. It casts a panel’s shadow: `shadow-28`, and `shadow-64` in dark mode.

Put the content between the header and the footer in a `SheetBody` when it can be taller than the sheet. It is then the one part that scrolls: the header and the footer stay, a hairline marks an edge that hides content, and keyboard users can tab to it and scroll.

In a left or right sheet the footer stacks its actions at the sheet’s width. A top or bottom sheet spans the window, so its actions sit in a row at the trailing edge at their own width.

A dialog opened from inside a sheet draws no second scrim. The sheet dims instead (`--dialog-nested-dim`), so only the dialog reads as active.

## Initial Focus

**This differs from shadcn/ui.** A sheet opens with focus on its first control outside the footer, or on the sheet itself, so pressing Enter right away never confirms. To focus something else, pass `initialFocus` a ref; pass `false` to keep focus on the trigger.

```tsx
import * as React from "react"

import { Sheet, SheetContent, SheetTrigger, Input } from "@prismshadow/penguin-kit"

export function Rename() {
  const nameRef = React.useRef<HTMLInputElement>(null)
  return (
    <Sheet>
      <SheetTrigger>Rename</SheetTrigger>
      <SheetContent initialFocus={nameRef}>
        <Input ref={nameRef} aria-label="Name" />
      </SheetContent>
    </Sheet>
  )
}
```

## A whole example

```tsx
import {
  Button,
  Input,
  Label,
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@prismshadow/penguin-kit"

export default function SheetDemo() {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="outline" />}>Edit agent</SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Edit agent</SheetTitle>
        </SheetHeader>
        <div className="grid flex-1 auto-rows-min gap-6 px-4">
          <div className="grid gap-3">
            <Label htmlFor="sheet-demo-name">Name</Label>
            <Input id="sheet-demo-name" defaultValue="Reviewer" />
          </div>
          <div className="grid gap-3">
            <Label htmlFor="sheet-demo-username">ID</Label>
            <Input id="sheet-demo-username" defaultValue="reviewer" />
          </div>
        </div>
        <SheetFooter>
          <Button type="submit">Save changes</Button>
          <SheetClose render={<Button variant="outline" />}>Close</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
```
