# Search Input

A search box with a clear button that empties on Escape.

Import from `@prismshadow/penguin-kit`: `SearchInput`.

## Props

- **SearchInput** `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `onClear?: () => void`, `size?: "default" | "lg" | "sm"`, `variant?: "default" | "plain"`, `touch?: boolean`, `icon?`

## Usage

```tsx
import { SearchInput } from "@prismshadow/penguin-kit"
```

```tsx
<SearchInput placeholder="Search chats…" onValueChange={(query) => console.log(query)} />
```

Use it to filter what is already on screen. It has no visible label. Screen readers call it “Search” unless you pass an `aria-label`.

With text in the box, Escape only clears it; the dialog or popover around it stays open until the next press. Its `ref` points at the `<input>`.

For other addons, such as a result count, build your own search box from an [`InputGroup`](input-group.md).

## A whole example

```tsx
import * as React from "react"

import { SearchInput } from "@prismshadow/penguin-kit"

const pages = ["Appearance", "Models", "Plugins", "Usage"]

export default function SearchInputPlain() {
  const [query, setQuery] = React.useState("")
  const shown = pages.filter((page) => page.toLowerCase().includes(query.toLowerCase()))
  return (
    <div className="w-full max-w-xs overflow-hidden rounded-xl border bg-popover">
      <div className="border-b">
        <SearchInput variant="plain" size="lg" value={query} onValueChange={setQuery} placeholder="Search settings…" aria-label="Search settings" />
      </div>
      <ul className="p-3 text-sm">
        {shown.map((page) => (
          <li key={page} className="py-1">
            {page}
          </li>
        ))}
        {shown.length === 0 ? <li className="py-1 text-muted-foreground">No settings match.</li> : null}
      </ul>
    </div>
  )
}
```
