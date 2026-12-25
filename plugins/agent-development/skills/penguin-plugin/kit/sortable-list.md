# Sortable List

A list people put in order by dragging, or from the keyboard.

Import from `@prismshadow/penguin-kit`: `SortableList`, `SortableItem`, `SortableItemLabel`, `SortableItemHandle`, `SortableDropLine`.

## Props

- **SortableList** `value?: string[]`, `defaultValue?: string[]`, `onValueChange?: (value: string[]) => void`
- **SortableDropLine** `edge: "above" | "below"`

## Usage

```tsx
import * as React from "react"
import {
  SortableItem,
  SortableItemHandle,
  SortableItemLabel,
  SortableList,
} from "@prismshadow/penguin-kit"
```

```tsx
const names: Record<string, string> = { opus: "Claude Opus 5.5", sonnet: "Claude Sonnet 5.5" }

export function FallbackOrder() {
  const [order, setOrder] = React.useState(["opus", "sonnet"])
  return (
    <SortableList value={order} onValueChange={setOrder} aria-label="Fallback order">
      {order.map((id) => (
        <SortableItem key={id} value={id}>
          <SortableItemHandle />
          <SortableItemLabel>{names[id]}</SortableItemLabel>
        </SortableItem>
      ))}
    </SortableList>
  )
}
```

`value` is the item ids in order. Render the items from it, and set it again from `onValueChange`. Name the list with `aria-label`.

Screen readers name the handle from `SortableItemLabel`, such as “Drag to reorder: Claude Opus 5.5”, and announce each move.

## A whole example

```tsx
import { SortableDropLine } from "@prismshadow/penguin-kit"

const rows = ["Fix flaky e2e in session list", "Migrate settings forms to Field", "Draft release notes for 0.3"]

export function SortableListDropLine() {
  return (
    <ul className="flex w-full max-w-xs flex-col text-sm">
      {rows.map((title, i) => (
        <li key={title} className={i === 0 ? "text-muted-foreground px-3 py-2" : "relative px-3 py-2"}>
          {i === 1 && <SortableDropLine edge="below" />}
          <span className="block truncate">{title}</span>
        </li>
      ))}
    </ul>
  )
}
```
