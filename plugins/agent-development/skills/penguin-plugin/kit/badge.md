# Badge

A small label for a status, a count or a tag.

Import from `@prismshadow/penguin-kit`: `Badge`, `badgeVariants`.

## Props

- **Badge** `variant?`

## Usage

```tsx
import { Badge } from "@prismshadow/penguin-kit"
```

```tsx
<Badge variant="secondary">Badge</Badge>
```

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
