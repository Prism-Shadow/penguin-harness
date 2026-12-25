# Dropdown Menu

A list of actions or options that opens from a button.

Import from `@prismshadow/penguin-kit`: `DropdownMenu`, `DropdownMenuPortal`, `DropdownMenuTrigger`, `DropdownMenuContent`, `DropdownMenuGroup`, `DropdownMenuLabel`, `DropdownMenuItem`, `DropdownMenuCheckboxItem`, `DropdownMenuRadioGroup`, `DropdownMenuRadioItem`, `DropdownMenuSeparator`, `DropdownMenuShortcut`, `DropdownMenuSub`, `DropdownMenuSubTrigger`, `DropdownMenuSubContent`.

## Props

- **DropdownMenu** `defaultOpen?: boolean`, `loopFocus?: boolean`, `highlightItemOnHover?: boolean`, `modal?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `onItemHighlighted?: (highlightedItem: HTMLElement | undefined) => void`, `open?: boolean`, `orientation?: "horizontal" | "vertical"`, `disabled?: boolean`, `closeParentOnEsc?: boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **DropdownMenuPortal** `keepMounted?: boolean`, `container?: HTMLElement | RefObject<HTMLElement | ShadowRoot | null> | ShadowRoot`
- **DropdownMenuTrigger** `disabled?: boolean`, `payload?: unknown`, `delay?: number`, `closeDelay?: number`, `openOnHover?: boolean`
- **DropdownMenuContent** `id?: string`, `finalFocus?`, `anchor?`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`, `fromKey?: boolean`
- **DropdownMenuLabel** `inset?: boolean`
- **DropdownMenuItem** `label?: string`, `id?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `closeOnClick?: boolean`, `onSelect?: MenuSelectHandler`, `inset?: boolean`, `variant?: "default" | "destructive"`, `hotkey?: string`
- **DropdownMenuCheckboxItem** `defaultChecked?: boolean`, `label?: string`, `id?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `checked?: boolean`, `closeOnClick?: boolean`, `onCheckedChange?: (checked: boolean) => void`, `onSelect?: MenuSelectHandler`, `inset?: boolean`
- **DropdownMenuRadioGroup** `value?: any`, `defaultValue?: any`, `onValueChange?: (value: any) => void`, `disabled?: boolean`
- **DropdownMenuRadioItem** `label?: string`, `id?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `value: any`, `closeOnClick?: boolean`, `onSelect?: MenuSelectHandler`, `inset?: boolean`
- **DropdownMenuSeparator** `orientation?: "horizontal" | "vertical"`
- **DropdownMenuSub** `onOpenChange?: (open: boolean) => void`, `closeParentOnEsc?: boolean`, `disabled?: boolean`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `orientation?: "horizontal" | "vertical"`, `highlightItemOnHover?: boolean`, `onItemHighlighted?: (highlightedItem: HTMLElement | undefined) => void`, `loopFocus?: boolean`
- **DropdownMenuSubTrigger** `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `label?: string`, `id?: string`, `disabled?: boolean`, `delay?: number`, `closeDelay?: number`, `openOnHover?: boolean`, `inset?: boolean`
- **DropdownMenuSubContent** `id?: string`, `finalFocus?`, `anchor?`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`, `fromKey?: boolean`

## Usage

```tsx
import { Button } from "@prismshadow/penguin-kit"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<DropdownMenu>
  <DropdownMenuTrigger render={<Button variant="outline" />}>
    Chat actions
  </DropdownMenuTrigger>
  <DropdownMenuContent>
    <DropdownMenuGroup>
      <DropdownMenuLabel>Chat</DropdownMenuLabel>
      <DropdownMenuItem>Rename</DropdownMenuItem>
      <DropdownMenuItem>Branch</DropdownMenuItem>
    </DropdownMenuGroup>
    <DropdownMenuSeparator />
    <DropdownMenuGroup>
      <DropdownMenuItem>Pin</DropdownMenuItem>
      <DropdownMenuItem>Archive</DropdownMenuItem>
    </DropdownMenuGroup>
  </DropdownMenuContent>
</DropdownMenu>
```

## Composition

Use the following composition to build a `DropdownMenu`:

```text
DropdownMenu
├── DropdownMenuTrigger
└── DropdownMenuContent
    ├── DropdownMenuGroup
    │   ├── DropdownMenuLabel
    │   ├── DropdownMenuItem
    │   └── DropdownMenuItem
    ├── DropdownMenuSeparator
    ├── DropdownMenuGroup
    │   ├── DropdownMenuLabel
    │   ├── DropdownMenuCheckboxItem
    │   └── DropdownMenuCheckboxItem
    ├── DropdownMenuSeparator
    ├── DropdownMenuGroup
    │   ├── DropdownMenuLabel
    │   └── DropdownMenuRadioGroup
    │       ├── DropdownMenuRadioItem
    │       └── DropdownMenuRadioItem
    └── DropdownMenuSub
        ├── DropdownMenuSubTrigger
        └── DropdownMenuSubContent
            └── DropdownMenuGroup
                ├── DropdownMenuLabel
                ├── DropdownMenuItem
                └── DropdownMenuItem
```

## A whole example

```tsx
import * as React from "react"

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-kit"

export function DropdownMenuRadioGroupDemo() {
  const [sort, setSort] = React.useState("recent")

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        Sort by
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sort chats by</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
            <DropdownMenuRadioItem value="recent">Last active</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="cost">Cost</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
```
