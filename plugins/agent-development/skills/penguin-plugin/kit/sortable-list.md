# Sortable List

A list people put in order by dragging, or from the keyboard.

Import from `@prismshadow/penguin-kit`: `SortableList`, `SortableItem`, `SortableItemLabel`, `SortableItemHandle`.

## Props

- **SortableList** `value?: string[]`, `defaultValue?: string[]`, `onValueChange?: (value: string[]) => void`

## Usage

```tsx
import * as React from "react"
import {
  SortableItem,
  SortableItemHandle,
  SortableItemLabel,
  SortableList,
} from "@prismshadow/penguin-kit"
```

```tsx
const names: Record<string, string> = { opus: "Claude Opus 5.5", sonnet: "Claude Sonnet 5.5" }

export function FallbackOrder() {
  const [order, setOrder] = React.useState(["opus", "sonnet"])
  return (
    <SortableList value={order} onValueChange={setOrder} aria-label="Fallback order">
      {order.map((id) => (
        <SortableItem key={id} value={id}>
          <SortableItemHandle />
          <SortableItemLabel>{names[id]}</SortableItemLabel>
        </SortableItem>
      ))}
    </SortableList>
  )
}
```

`value` is the item ids in order. Render the items from it, and set it again from `onValueChange`. Name the list with `aria-label`.

Screen readers name the handle from `SortableItemLabel`, such as “Drag to reorder: Claude Opus 5.5”, and announce each move.

## A whole example

```tsx
import * as React from "react"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, useReorder } from "@prismshadow/penguin-kit"

/** Drag a conversation: the others make room, and letting go puts it there. */
export function SortableListRows() {
  const [chats, setChats] = React.useState([
    "Fix the login redirect",
    "Weekly cost report",
    "Rename the plugin folder",
    "Draft the release notes",
  ])
  const reorder = useReorder({
    itemAt: (target) => target.closest("li"),
    pictureOf: (item) => item.querySelector("button"),
    among: (item) => item.parentElement!.querySelectorAll<HTMLElement>("li"),
    onReorder: ({ item, beside, after }) => {
      const [moved, next] = [item.textContent!, beside.textContent!]
      setChats((now) => {
        const others = now.filter((chat) => chat !== moved)
        others.splice(others.indexOf(next) + (after ? 1 : 0), 0, moved)
        return others
      })
    },
  })
  return (
    <SidebarProvider className="min-h-0 w-full max-w-xs">
      <SidebarMenu aria-label="Chats" {...reorder.props}>
        {chats.map((chat) => (
          <SidebarMenuItem key={chat}>
            <SidebarMenuButton>
              <span>{chat}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarProvider>
  )
}
```
