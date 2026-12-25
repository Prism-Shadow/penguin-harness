# Item

A row with media, a title, a description and actions.

Import from `@prismshadow/penguin-kit`: `Item`, `ItemMedia`, `ItemContent`, `ItemActions`, `ItemGroup`, `ItemSeparator`, `ItemTitle`, `ItemDescription`, `ItemHeader`, `ItemFooter`, `itemVariants`, `itemMediaVariants`.

## Props

- **Item** `variant?: "default" | "muted" | "outline"`, `size?: "default" | "sm" | "xs"`, `interactive?: boolean`
- **ItemMedia** `variant?: "default" | "icon" | "image"`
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
    └── ItemFooter
```

## Group

Use `ItemGroup` to group related items together. This differs from shadcn/ui: directly in a `CardContent`, the rows of a group without a frame line up with the card’s text by themselves. Such a row takes no `px-*` of its own: its padding is what the alignment counts on.

## A whole example

```tsx
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

const attachments = [
  {
    name: "e2e-failure.png",
    session: "Fix flaky e2e in session list",
    size: "184 KB",
    src: "https://images.unsplash.com/photo-1497366754035-f200968a6e72?w=120&auto=format&fit=crop&q=80",
  },
  {
    name: "settings-before.png",
    session: "Migrate settings forms to Field",
    size: "1.2 MB",
    src: "https://images.unsplash.com/photo-1497215728101-856f4ea42174?w=120&auto=format&fit=crop&q=80",
  },
  {
    name: "whiteboard.jpg",
    session: "Draft release notes for 0.3",
    size: "640 KB",
    src: "https://images.unsplash.com/photo-1497366811353-6870744d04b2?w=120&auto=format&fit=crop&q=80",
  },
]

export function ItemImage() {
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <ItemGroup className="gap-4">
        {attachments.map((file) => (
          <Item
            key={file.name}
            variant="outline"
            render={<a href="#" />}
          >
            <ItemMedia variant="image">
              <img src={file.src} alt="" width={32} height={32} className="object-cover" />
            </ItemMedia>
            <ItemContent>
              <ItemTitle className="font-mono">{file.name}</ItemTitle>
              <ItemDescription>{file.session}</ItemDescription>
            </ItemContent>
            <ItemContent className="flex-none text-center">
              <ItemDescription>{file.size}</ItemDescription>
            </ItemContent>
          </Item>
        ))}
      </ItemGroup>
    </div>
  )
}
```
