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

import { Button, MotionItem, MotionList } from "@prismshadow/penguin-kit"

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
  // The card's height follows the rows on spring.spatial.default, the rows' own spring, so it
  // closes the gap with them instead of snapping shut before they arrive.
  const list = React.useRef<HTMLUListElement>(null)
  const [height, setHeight] = React.useState<number>()
  React.useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={add} data-motion-action="add">
          <PlusIcon />
          New chat
        </Button>
        <Button variant="outline" size="sm" onClick={bump} data-motion-action="bump">
          Move the last to top
        </Button>
      </div>
      <div
        className="overflow-hidden rounded-lg border transition-[height] duration-(--duration-spring-spatial-default) ease-(--ease-spring-spatial-default) motion-reduce:transition-none"
        style={{ height: height == null ? undefined : height + 2 }}
      >
        <ul ref={list} className="relative flex flex-col p-1" data-motion-target>
          <MotionList>
            {rows.map((row) => (
              <MotionItem
                key={row.id}
                render={<li />}
                className="hover:bg-accent flex h-9 items-center justify-between gap-2 rounded-md ps-2.5 pe-1 text-sm"
              >
                <span className="truncate">{row.title}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Archive ${row.title}`}
                  onClick={() => archive(row.id)}
                  data-motion-action="archive"
                >
                  <ArchiveIcon />
                </Button>
              </MotionItem>
            ))}
          </MotionList>
        </ul>
      </div>
    </div>
  )
}
```
