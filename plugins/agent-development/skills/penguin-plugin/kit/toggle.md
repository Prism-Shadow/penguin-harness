# Toggle

A button that stays pressed, such as Bold.

Import from `@prismshadow/penguin-kit`: `Toggle`, `toggleVariants`.

## Props

- **Toggle** `pressed?: boolean`, `defaultPressed?: boolean`, `disabled?: boolean`, `onPressedChange?`, `value?: string`, `variant?: "default" | "outline" | "solid"`, `size?: "default" | "icon" | "icon-sm" | "lg" | "sm" | "xs"`, `align?: "center" | "start"`, `touch?: boolean`, `filled?: boolean`

## Usage

```tsx
import { Toggle } from "@prismshadow/penguin-kit"
```

```tsx
<Toggle>Bookmark</Toggle>
```

## Row of Words

Use `align="start"` for a row that can be pinned or picked: as wide as its place, and a long one wraps.

`size="xs"` has the 12px text of a dense panel. `touch` makes it at least 40px under a finger. This differs from shadcn/ui.

## A whole example

```tsx
import { BookmarkIcon } from "lucide-react"

import { Toggle } from "@prismshadow/penguin-kit"

export function ToggleDemo() {
  return (
    <Toggle aria-label="Toggle bookmark" size="sm" variant="outline">
      <BookmarkIcon className="group-aria-pressed/toggle:fill-foreground" />
      Bookmark
    </Toggle>
  )
}
```
