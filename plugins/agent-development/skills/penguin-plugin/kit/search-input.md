# Search Input

A search box with a clear button that empties on Escape.

Import from `@prismshadow/penguin-kit`: `SearchInput`.

## Props

- **SearchInput** `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `onClear?: () => void`, `size?: "default" | "sm"`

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
import { SearchInput } from "@prismshadow/penguin-kit"

export default function SearchInputDisabled() {
  return <SearchInput className="max-w-xs" placeholder="Search files…" defaultValue="field.tsx" disabled />
}
```
