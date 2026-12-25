# Button

Starts an action. A link can borrow its look.

Import from `@prismshadow/penguin-kit`: `Button`, `buttonVariants`.

## Props

- **Button** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`

## Usage

```tsx
import { Button } from "@prismshadow/penguin-kit"
```

```tsx
<Button variant="outline">Button</Button>
```

## Link

A link button is its words alone: no padding at the sides, so it lines up with the text around it. Its height is that of its `size`, and a short word can still be hit. This differs from shadcn/ui, so take no padding off yourself:

```tsx
<Button variant="link" size="sm">Change the limit</Button>
```

## Rounded

Use `shape="pill"` for a button with round ends. With an `icon` size it is a circle. This differs from shadcn/ui, which takes a class for it.

```tsx
<Button shape="pill">Get started</Button>
```

`shape="cell"` fills a cell of a grid from edge to edge, such as a day of a calendar: no corners, no padding and no height of its own.

## A whole example

```tsx
import { ArrowUpIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"

export default function ButtonDemo() {
  return (
    <div className="flex flex-wrap items-center gap-2 md:flex-row">
      <Button variant="outline">Run tests</Button>
      <Button variant="outline" size="icon" aria-label="Send">
        <ArrowUpIcon />
      </Button>
    </div>
  )
}
```
