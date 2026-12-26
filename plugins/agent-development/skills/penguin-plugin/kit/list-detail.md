# List Detail

A list of places and the chosen one beside it, or one of the two on a narrow page.

Import from `@prismshadow/penguin-kit`: `ListDetail`, `ListDetailList`, `ListDetailContent`, `ListDetailBack`.

## Props

- **ListDetail** `open?: boolean`, `onOpenChange?: (open: boolean) => void`
- **ListDetailBack** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`

## Usage

```tsx
import * as React from "react"
import {
  ListDetail,
  ListDetailBack,
  ListDetailContent,
  ListDetailList,
} from "@prismshadow/penguin-kit"
```

```tsx
export function Providers() {
  const [open, setOpen] = React.useState(false)

  return (
    <ListDetail open={open} onOpenChange={setOpen}>
      <ListDetailList aria-label="Providers">
        {/* Choosing a row also calls setOpen(true). */}
      </ListDetailList>
      <ListDetailContent>
        <ListDetailBack>Providers</ListDetailBack>
        …
      </ListDetailContent>
    </ListDetail>
  )
}
```

## Composition

```text
ListDetail
├── ListDetailList
│   └── SidebarMenu
└── ListDetailContent
    └── ListDetailBack
```

The two columns depend on the component’s own width, not the window’s. From 32rem they stand side by side, and the list stays in view while the page scrolls. It has no margin of its own: put it into a [PageFrame](page-header.md).

Below that, choosing a row opens it in place of the list, and `ListDetailBack` leads back. Focus moves with it: to the way back, then to the row it left from. The same happens when the page gets narrow or wide by itself, for example as a sidebar opens, and hides the row or the way back that had the focus.
