# Item

A row with media, a title, a description and actions.

Import from `@prismshadow/penguin-kit`: `Item`, `ItemButton`, `ItemMedia`, `ItemContent`, `ItemActions`, `ItemNext`, `ItemGroup`, `ItemSeparator`, `ItemTitle`, `ItemDescription`, `ItemHeader`, `ItemFooter`, `itemVariants`, `itemMediaVariants`.

## Props

- **Item** `variant?: "default" | "muted" | "outline"`, `size?: "default" | "sm" | "xs"`, `interactive?: boolean`
- **ItemButton** `variant?: "default" | "muted" | "outline"`, `size?: "default" | "sm" | "xs"`
- **ItemMedia** `variant?: "default" | "icon" | "image"`, `align?: "center"`
- **ItemActions** `beside?: boolean`
- **ItemGroup** `variant?: "default" | "outline"`, `flush?: boolean`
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

## A whole example

```tsx
import { Item, ItemContent, ItemGroup, ItemTitle } from "@prismshadow/penguin-kit"

const files = ["notes/release.md", "src/upload.ts", "src/upload.test.ts", "assets/cover.png", "README.md", "package.json"]

export function ItemGroupOutline() {
  return (
    <ItemGroup variant="outline" aria-label="Files that will be replaced" className="max-h-40 max-w-sm">
      {files.map((file) => (
        <Item key={file} size="xs">
          <ItemContent>
            <ItemTitle className="font-mono font-normal">{file}</ItemTitle>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  )
}
```
