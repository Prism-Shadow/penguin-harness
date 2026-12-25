# Popover

A panel that opens from a button, for a short note or a few settings beside it.

Import from `@prismshadow/penguin-kit`: `POPUP_COLLISION_PADDING`, `Popover`, `PopoverContent`, `PopoverDescription`, `PopoverHeader`, `PopoverTitle`, `PopoverTrigger`, `PopupAnchorProvider`, `PopupAnchorReset`, `PopupSide`, `usePopupPlacement`.

## Props

- **Popover** `defaultOpen?: boolean`, `open?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `modal?: "trap-focus" | boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **PopoverContent** `initialFocus?`, `finalFocus?`, `align?: "center" | "end" | "start"`, `anchor?`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`, `collisionAvoidance?: SideFlipMode | SideShiftMode`, `animateSize?: boolean`, `variant?: "default" | "surface"`
- **PopoverTrigger** `id?: string`, `payload?: unknown`, `openOnHover?: boolean`, `delay?: number`, `closeDelay?: number`
- **PopupAnchorProvider** `anchor: RefObject<HTMLElement | null>`

## Usage

```tsx
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Button,
} from "@prismshadow/penguin-kit"
```

```tsx
<Popover>
  <PopoverTrigger render={<Button variant="outline" />}>
    Budget
  </PopoverTrigger>
  <PopoverContent>
    <PopoverHeader>
      <PopoverTitle>Session limits</PopoverTitle>
      <PopoverDescription>The session pauses at $20.00.</PopoverDescription>
    </PopoverHeader>
  </PopoverContent>
</Popover>
```

Name every popover: use a `PopoverTitle`, or an `aria-label` on `PopoverContent` when there is no visible title.

## Composition

Use the following composition to build a `Popover`:

```text
Popover
├── PopoverTrigger
└── PopoverContent
```

## Initial Focus

**This differs from shadcn/ui.** A popover that holds a `Calendar` opens with focus on the selected day, or today, so the arrow keys work at once. Other popovers focus their first control. To focus something else, pass `initialFocus` a ref; pass `false` to keep focus on the trigger.

## Focus After Closing

**This differs from shadcn/ui.** Focus moves as the popover starts to close, so a key pressed right after Escape is not lost.

- Somebody was writing in a field when it opened: that field has the focus again, and they write on.
- A key opened it from its trigger: the trigger has it.
- The mouse opened it, and nobody was writing: nothing has it. Space would open the popover again.

This makes a popover the part for a picker beside a message box. A [Select](select.md) gives the focus to its own trigger. To send it somewhere else, pass `finalFocus` a ref.

## A whole example

```tsx
import { Button, Popover, PopoverContent, PopoverTrigger } from "@prismshadow/penguin-kit"

export function PopoverAlignments() {
  return (
    <>
      <div className="flex gap-6">
        <Popover>
          <PopoverTrigger render={<Button variant="outline" size="sm" />}>
            Start
          </PopoverTrigger>
          <PopoverContent align="start" className="w-40">
            Aligned to start
          </PopoverContent>
        </Popover>
        <Popover>
          <PopoverTrigger render={<Button variant="outline" size="sm" />}>
            Center
          </PopoverTrigger>
          <PopoverContent align="center" className="w-40">
            Aligned to center
          </PopoverContent>
        </Popover>
        <Popover>
          <PopoverTrigger render={<Button variant="outline" size="sm" />}>
            End
          </PopoverTrigger>
          <PopoverContent align="end" className="w-40">
            Aligned to end
          </PopoverContent>
        </Popover>
      </div>
    </>
  )
}
```
