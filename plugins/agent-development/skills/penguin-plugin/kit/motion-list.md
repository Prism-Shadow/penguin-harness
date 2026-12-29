# Motion List

Animates rows as they are added, removed or reordered.

Import from `@prismshadow/penguin-kit`: `MotionList`, `MotionListGroup`, `MotionItem`.

## Props

- **MotionList** `animate?: boolean`, `initial?: boolean`
- **MotionItem** `layoutId?: string`, `fadeIn?: boolean`, `layoutDependency?: unknown`

## Usage

```tsx
import { MotionItem, MotionList } from "@prismshadow/penguin-kit"
```

```tsx fragment
<ul className="relative">
  <MotionList>
    {rows.map((row) => (
      <MotionItem key={row.id} render={<li />}>
        {row.title}
      </MotionItem>
    ))}
  </MotionList>
</ul>
```

`MotionList` renders no element. Put it inside the list and make the list `relative`.

`render` also takes a component, if it passes its props and `ref` to its element.

```tsx fragment
<SidebarMenu className="relative">
  <MotionList>
    {sessions.map((s) => (
      <MotionItem key={s.id} render={<SidebarMenuItem />}>
        <SidebarMenuButton>{s.title}</SidebarMenuButton>
      </MotionItem>
    ))}
  </MotionList>
</SidebarMenu>
```

## A whole example

```tsx
import * as React from "react"
import { ArchiveIcon, PlusIcon } from "lucide-react"

import {
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
  MotionItem,
  MotionList,
} from "@prismshadow/penguin-kit"

// demo-data's sessions, newest first: the first four start the list, the rest arrive as new ones.
const titles = [
  "Fix the flaky upload test",
  "Bump Vite and fix the build",
  "Fix flaky e2e in session list",
  "Migrate settings forms to Field",
  "Draft release notes for 0.3",
  "Release checklist for 0.3",
]

export function MotionListDemo() {
  const next = React.useRef(4)
  const [rows, setRows] = React.useState(() => titles.slice(0, 4).map((title, id) => ({ id, title })))
  const add = () => {
    const id = next.current++
    setRows((r) => [{ id, title: titles[id % titles.length] }, ...r])
  }
  // The last row moves to the top, as a session with a new reply would.
  const bump = () => setRows((r) => (r.length > 1 ? [r[r.length - 1], ...r.slice(0, -1)] : r))
  const archive = (id: number) => setRows((r) => r.filter((row) => row.id !== id))
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={add} data-motion-action="add">
          <PlusIcon />
          New chat
        </Button>
        <Button variant="outline" size="sm" onClick={bump} data-motion-action="bump">
          Move the last to top
        </Button>
      </div>
      <ItemGroup className="relative gap-0" data-motion-target>
        <MotionList>
          {rows.map((row) => (
            <MotionItem key={row.id} render={<Item size="sm" />}>
              <ItemContent>
                <ItemTitle>{row.title}</ItemTitle>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Archive ${row.title}`}
                  onClick={() => archive(row.id)}
                  data-motion-action="archive"
                >
                  <ArchiveIcon />
                </Button>
              </ItemActions>
            </MotionItem>
          ))}
        </MotionList>
      </ItemGroup>
    </div>
  )
}
```
