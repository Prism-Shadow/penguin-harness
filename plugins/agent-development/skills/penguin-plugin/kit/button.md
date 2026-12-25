# Button

Starts an action. A link can borrow its look.

Import from `@prismshadow/penguin-kit`: `Button`, `buttonVariants`.

## Props

- **Button** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `unchanged?: boolean`

## Usage

```tsx
import { Button } from "@prismshadow/penguin-kit"
```

```tsx
<Button variant="outline">Button</Button>
```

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
