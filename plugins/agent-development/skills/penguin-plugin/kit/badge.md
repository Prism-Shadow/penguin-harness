# Badge

A small label for a status, a count or a tag.

Import from `@prismshadow/penguin-kit`: `Badge`, `badgeVariants`.

## Props

- **Badge** `variant?`, `size?: "default" | "lg" | "sm"`, `shape?: "circle" | "default"`

## Usage

```tsx
import { Badge } from "@prismshadow/penguin-kit"
```

```tsx
<Badge variant="secondary">Badge</Badge>
```

## Size

`sm` fits in a dense row. `lg` holds a button at its end, for a filter that can be taken away: put an `icon-xs` ghost button last in it, and the badge makes it round.

`shape="circle"` is for one or two digits, such as a day. This differs from shadcn/ui.

## A whole example

```tsx
import { Badge } from "@prismshadow/penguin-kit"

export default function BadgeDemo() {
  return (
    <div className="flex w-full flex-wrap justify-center gap-2">
      <Badge>New</Badge>
      <Badge variant="secondary">Running</Badge>
      <Badge variant="destructive">Failed</Badge>
      <Badge variant="outline">Queued</Badge>
    </div>
  )
}
```
