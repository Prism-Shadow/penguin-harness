# Icon Tile

The small square that an icon or a maker’s mark stands on, before a name.

Import from `@prismshadow/penguin-kit`: `IconTile`.

## Props

- **IconTile** `color?: "blue" | "green" | "olive" | "orange" | "pink" | "teal" | "violet"`, `size?: number`, `variant?: "brand" | "dashed" | "muted"`

## Usage

```tsx
import { IconTile } from "@prismshadow/penguin-kit"
```

```tsx
<IconTile size={28}>
  <BlocksIcon />
</IconTile>
```

## A whole example

```tsx
import { BlocksIcon, HexagonIcon, PlusIcon } from "lucide-react"

import { IconTile } from "@prismshadow/penguin-kit"

export function IconTileDemo() {
  return (
    <div className="flex flex-wrap items-center gap-6 text-sm">
      <span className="flex items-center gap-2">
        <IconTile>
          <BlocksIcon />
        </IconTile>
        Skills
      </span>
      <span className="flex items-center gap-2">
        <IconTile variant="dashed">
          <PlusIcon />
        </IconTile>
        Choose a picture
      </span>
      <span className="flex items-center gap-2">
        <IconTile variant="brand" size={24}>
          <HexagonIcon />
        </IconTile>
        Hexagon Labs
      </span>
    </div>
  )
}
```
