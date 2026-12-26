# Toggle Group

A row of toggles where one or several stay pressed, such as filters or text styles.

Import from `@prismshadow/penguin-kit`: `ToggleGroup`, `ToggleGroupItem`.

## Props

- **ToggleGroup** `value?: readonly string[]`, `defaultValue?: readonly string[]`, `onValueChange?`, `disabled?: boolean`, `orientation?: "horizontal" | "vertical"`, `loopFocus?: boolean`, `multiple?: boolean`, `variant?: "default" | "outline" | "solid"`, `size?: "default" | "icon" | "icon-sm" | "lg" | "sm" | "xs"`, `align?: "center" | "start"`, `touch?: boolean`, `spacing?: number`
- **ToggleGroupItem** `pressed?: boolean`, `defaultPressed?: boolean`, `disabled?: boolean`, `onPressedChange?`, `value?: string`, `variant?: "default" | "outline" | "solid"`, `size?: "default" | "icon" | "icon-sm" | "lg" | "sm" | "xs"`, `align?: "center" | "start"`, `touch?: boolean`

## Usage

```tsx
import { BoldIcon, ItalicIcon, UnderlineIcon } from "lucide-react"

import { ToggleGroup, ToggleGroupItem } from "@prismshadow/penguin-kit"
```

```tsx
<ToggleGroup defaultValue={["all"]}>
  <ToggleGroupItem value="all">All</ToggleGroupItem>
  <ToggleGroupItem value="running">Running</ToggleGroupItem>
  <ToggleGroupItem value="waiting">Waiting</ToggleGroupItem>
</ToggleGroup>
```

At most one item is pressed at a time. Add `multiple` to allow several. The value is always an array; there is no Radix `type` prop.

```tsx
<ToggleGroup multiple defaultValue={["bold", "italic"]}>
  <ToggleGroupItem value="bold" aria-label="Bold">
    <BoldIcon />
  </ToggleGroupItem>
  <ToggleGroupItem value="italic" aria-label="Italic">
    <ItalicIcon />
  </ToggleGroupItem>
  <ToggleGroupItem value="underline" aria-label="Underline">
    <UnderlineIcon />
  </ToggleGroupItem>
</ToggleGroup>
```

## Composition

Use the following composition to build a `ToggleGroup`:

```text
ToggleGroup
├── ToggleGroupItem
└── ToggleGroupItem
```

## A whole example

```tsx
import { Bold, Italic, Underline } from "lucide-react"

import {
  ToggleGroup,
  ToggleGroupItem,
} from "@prismshadow/penguin-kit"

export function ToggleGroupDemo() {
  return (
    <ToggleGroup variant="outline" multiple defaultValue={["bold"]}>
      <ToggleGroupItem value="bold" aria-label="Toggle bold">
        <Bold />
      </ToggleGroupItem>
      <ToggleGroupItem value="italic" aria-label="Toggle italic">
        <Italic />
      </ToggleGroupItem>
      <ToggleGroupItem value="underline" aria-label="Toggle underline">
        <Underline />
      </ToggleGroupItem>
    </ToggleGroup>
  )
}
```
