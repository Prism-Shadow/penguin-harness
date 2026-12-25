# Item

A row with media, a title, a description and actions.

Import from `@prismshadow/penguin-kit`: `Item`, `ItemButton`, `ItemMedia`, `ItemContent`, `ItemActions`, `ItemNext`, `ItemGroup`, `ItemSeparator`, `ItemTitle`, `ItemDescription`, `ItemHeader`, `ItemFooter`, `itemVariants`, `itemMediaVariants`.

## Props

- **Item** `variant?: "default" | "muted" | "outline"`, `size?: "default" | "sm" | "xs"`, `interactive?: boolean`
- **ItemButton** `variant?: "default" | "muted" | "outline"`, `size?: "default" | "sm" | "xs"`
- **ItemMedia** `variant?: "default" | "icon" | "image"`, `align?: "center"`
- **ItemActions** `beside?: boolean`
- **ItemGroup** `flush?: boolean`
- **ItemSeparator** `orientation?: "horizontal" | "vertical"`
- **ItemTitle** `lines?: 1 | 2`

## Usage

```tsx
import { BadgeCheckIcon } from "lucide-react"

import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemNext,
  ItemTitle,
  Button,
  ItemFooter,
  ItemGroup,
  ItemHeader,
  ItemSeparator,
} from "@prismshadow/penguin-kit"
```

```tsx
<Item>
  <ItemMedia variant="icon">
    <BadgeCheckIcon />
  </ItemMedia>
  <ItemContent>
    <ItemTitle>Title</ItemTitle>
    <ItemDescription>Description</ItemDescription>
  </ItemContent>
  <ItemActions>
    <Button>Action</Button>
  </ItemActions>
</Item>
```

## Composition

Use the following composition to build an `Item`:

```text
ItemGroup
└── Item
    ├── ItemHeader
    ├── ItemMedia
    ├── ItemContent
    │   ├── ItemTitle
    │   └── ItemDescription
    ├── ItemActions
    ├── ItemNext
    └── ItemFooter
```

## Group

Use `ItemGroup` to group related items together. This differs from shadcn/ui: directly in a `CardContent`, the rows of a group without a frame line up with the card’s text by themselves. Such a row takes no `px-*` of its own: its padding is what the alignment counts on.

Set `flush` on a list without a frame that stands under a heading or a text. The rows’ words and icons then stand on that edge, and the ground under the pointer reaches out past it. Leave it off for `outline` and `muted` Items, whose own edge stands under the heading, and for a group with a border.

Directly in a card a list stands on the text’s edge without it.

## A whole example

```tsx
import { CircleDotIcon, CircleSlashIcon } from "lucide-react"

import {
  GlideHighlight,
  ItemActions,
  ItemButton,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

const issues = [
  { title: "Fix the sign-in page", state: "In progress", icon: CircleDotIcon },
  { title: "Renew the certificate", state: "Blocked", icon: CircleSlashIcon },
]

export function ItemButtonDemo() {
  return (
    <GlideHighlight render={<ItemGroup className="w-full max-w-md gap-1" />}>
      {issues.map(({ title, state, icon: Icon }) => (
        <ItemButton key={title} size="sm">
          <ItemMedia variant="icon">
            <Icon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>{title}</ItemTitle>
          </ItemContent>
          <ItemActions className="text-muted-foreground">{state}</ItemActions>
        </ItemButton>
      ))}
    </GlideHighlight>
  )
}
```
