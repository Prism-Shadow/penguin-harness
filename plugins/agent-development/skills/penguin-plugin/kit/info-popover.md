# Info Popover

A circled “?” after a title, a column header or a field label that explains it.

Import from `@prismshadow/penguin-kit`: `InfoPopover`.

## Props

- **InfoPopover** `align?: "center" | "end" | "start"`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `subject?: string`, `contentClassName?: string`, `delay?: number`, `closeDelay?: number`

## Usage

```tsx
import { InfoPopover } from "@prismshadow/penguin-kit"
```

```tsx
<h3 className="flex items-center gap-1.5">
  Monthly budget
  <InfoPopover subject="Monthly budget">
    Once it is spent, agents finish their current turn and start no new sessions.
  </InfoPopover>
</h3>
```

`subject` names the “?” after what it explains: “More info: Monthly budget”. Without it, a screen reader hears only “More info”.

## A whole example

```tsx
import { InfoPopover } from "@prismshadow/penguin-kit"

export default function InfoPopoverDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-1">
      <h3 className="flex items-center gap-1.5 text-sm font-medium">
        Monthly budget
        <InfoPopover subject="Monthly budget">
          Once it is spent, agents finish their current turn and start no new sessions.{" "}
          <a href="#budgets">How budgets work</a>
        </InfoPopover>
      </h3>
      <p className="text-2xl font-semibold tabular-nums">$64.20 / $100</p>
    </div>
  )
}
```
