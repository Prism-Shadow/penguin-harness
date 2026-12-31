# Badge

A small label for a status, a count or a tag.

Import from `@prismshadow/penguin-kit`: `Badge`, `badgeVariants`.

## Props

- **Badge** `variant?`, `size?: "default" | "lg" | "sm"`, `shape?: "circle" | "default"`, `color?: "blue" | "green" | "olive" | "orange" | "pink" | "teal" | "violet"`

## Usage

```tsx
import { Badge } from "@prismshadow/penguin-kit"
```

```tsx
<Badge variant="secondary">Badge</Badge>
```

## Color

`color` tells kinds apart: a category, a source, a type. It takes the place of `variant` and says nothing about how something went. This differs from shadcn/ui.

Let `kindColorsOf` choose. A thing then has the same color in a list, on a tag and in a chart, and up to four that stand together never share one. For one thing alone there is `kindColorOf(id, own)`, where `own` is what a person chose.

```tsx
import { Badge, kindColorsOf } from "@prismshadow/penguin-kit"

const colors = kindColorsOf(["Design", "Events", "Travel"])

export const Kind = ({ name }: { name: string }) => <Badge color={colors.get(name)}>{name}</Badge>
```

Keep to three or four colors in one view. Beside a status use `blue`, `teal`, `violet` or `pink`: the others can read as a warning or a success.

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
