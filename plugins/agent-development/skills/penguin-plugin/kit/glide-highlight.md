# Glide Highlight

One hover fill that glides between the items of a list, a nav row or a grid.

Import from `@prismshadow/penguin-kit`: `GlideHighlight`.

## Props

- **GlideHighlight** `itemSelector?: string`, `restSelector?: string`

## Usage

```tsx
import { GlideHighlight, Item, ItemGroup } from "@prismshadow/penguin-kit"
```

```tsx
<GlideHighlight render={<ItemGroup />}>
  <Item render={<a href="/projects/penguin-harness" />}>penguin-harness</Item>
  <Item render={<a href="/projects/theme-pack" />}>theme-pack</Item>
</GlideHighlight>
```

The fill follows the pointer and keyboard focus to any element that matches `itemSelector`, and jumps instead of gliding under reduced motion. Items keep their own focus rings; give them no hover fill of their own (an `Item`’s is turned off for you).

## A whole example

```tsx
import { GlideHighlight } from "@prismshadow/penguin-kit"

const links = ["Overview", "Chats", "Agents", "Machines", "Settings"]

export default function GlideHighlightNav() {
  return (
    <nav aria-label="Workspace" className="scroll-fade-x scrollbar-none max-w-full overflow-x-auto">
      <GlideHighlight restSelector="[aria-current=page]" className="flex w-max gap-1">
        {links.map((l, i) => (
          <a
            key={l}
            href="#"
            aria-current={i === 1 ? "page" : undefined}
            className="text-muted-foreground aria-[current=page]:text-foreground rounded-md px-3 py-1.5 text-sm font-medium transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            {l}
          </a>
        ))}
      </GlideHighlight>
    </nav>
  )
}
```
