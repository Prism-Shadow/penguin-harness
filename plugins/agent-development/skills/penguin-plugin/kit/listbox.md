# Listbox

The look and roles of a list that one search box drives.

Import from `@prismshadow/penguin-kit`: `Listbox`, `listboxField`, `ListboxOption`, `ListboxLabel`.

## Props

- **Listbox** `empty?: boolean`
- **ListboxOption** `top?: string`, `height?: string`, `place: number`, `of: number`, `selected?: boolean`, `highlighted?: boolean`
- **ListboxLabel** `top?: string`, `height?: string`

## Usage

```tsx
import { Listbox, listboxField, ListboxLabel, ListboxOption } from "@prismshadow/penguin-kit"
```

```tsx
<Listbox id="models" aria-label="Models">
  <ListboxLabel>DeepSeek</ListboxLabel>
  <ListboxOption id="models-1" place={1} of={400} selected>
    DeepSeek V4
  </ListboxOption>
</Listbox>
```

## A whole example

```tsx
import * as React from "react"
import { Input, Listbox, listboxField, ListboxOption } from "@prismshadow/penguin-kit"

const files = Array.from({ length: 2000 }, (_, i) => `src/generated/part-${i + 1}.ts`)
const ROW = 2

export function ListboxDemo() {
  const [at, setAt] = React.useState(0)
  const [top, setTop] = React.useState(0)
  const box = React.useRef<HTMLDivElement>(null)
  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize)
  const go = (to: number) => {
    const next = Math.max(0, Math.min(files.length - 1, to))
    const row = ROW * rem()
    const el = box.current!
    el.scrollTop = Math.max((next + 1) * row - el.clientHeight, Math.min(el.scrollTop, next * row))
    setAt(next)
  }
  const first = Math.max(0, Math.floor(top / ROW) - 2)
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Input
        {...listboxField("listbox-demo", `listbox-demo-${at}`)}
        aria-label="File"
        placeholder="Use the arrow keys"
        onKeyDown={(event) => {
          const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key]
          if (step === undefined) return
          event.preventDefault()
          go(at + step)
        }}
      />
      <Listbox
        ref={box}
        id="listbox-demo"
        aria-label="Files"
        className="h-72 overflow-y-auto"
        onScroll={(event) => setTop(event.currentTarget.scrollTop / rem())}
      >
        <div className="relative" style={{ height: `${files.length * ROW}rem` }}>
          {files.slice(first, first + 14).map((file, i) => (
            <ListboxOption
              key={file}
              id={`listbox-demo-${first + i}`}
              place={first + i + 1}
              of={files.length}
              selected={first + i === at}
              top={`${(first + i) * ROW}rem`}
              height={`${ROW}rem`}
              onClick={() => setAt(first + i)}
            >
              <span className="truncate">{file}</span>
            </ListboxOption>
          ))}
        </div>
      </Listbox>
    </div>
  )
}
```
