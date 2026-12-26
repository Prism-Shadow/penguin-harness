# Empty

What a list or panel shows when there’s nothing in it yet.

Import from `@prismshadow/penguin-kit`: `Empty`, `EmptyHeader`, `EmptyTitle`, `EmptyDescription`, `EmptyContent`, `EmptyMedia`, `emptyMediaVariants`.

## Props

- **Empty** `variant?: "default" | "muted" | "outline"`
- **EmptyMedia** `color?: "blue" | "green" | "olive" | "orange" | "pink" | "teal" | "violet"`, `variant?: "default" | "icon"`

## Usage

```tsx
import { FolderIcon } from "lucide-react"

import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
} from "@prismshadow/penguin-kit"
```

```tsx
<Empty>
  <EmptyHeader>
    <EmptyMedia variant="icon">
      <FolderIcon />
    </EmptyMedia>
    <EmptyTitle>No projects yet</EmptyTitle>
    <EmptyDescription>Create one to start working with agents.</EmptyDescription>
  </EmptyHeader>
  <EmptyContent>
    <Button>Create project</Button>
  </EmptyContent>
</Empty>
```

## Composition

Use the following composition to build an `Empty` state:

```text
Empty
├── EmptyHeader
│   ├── EmptyMedia
│   ├── EmptyTitle
│   └── EmptyDescription
└── EmptyContent
```

## Color

Give the icon a `color` when the page is empty the first time somebody opens it. Use the color its things have later. This differs from shadcn/ui.

## A whole example

```tsx
import { ArrowUpRightIcon, BotIcon } from "lucide-react"

import {
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@prismshadow/penguin-kit"

export default function EmptyDemo() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <BotIcon />
        </EmptyMedia>
        <EmptyTitle>No chats yet</EmptyTitle>
      </EmptyHeader>
      <EmptyContent className="flex-row flex-wrap justify-center gap-2">
        <Button>New chat</Button>
        <Button variant="outline">Import transcript</Button>
      </EmptyContent>
      <Button
        variant="link"
        render={<a href="#" />}
        className="text-muted-foreground"
        size="sm"
        nativeButton={false}
      >
        Read the guide <ArrowUpRightIcon />
      </Button>
    </Empty>
  )
}
```
