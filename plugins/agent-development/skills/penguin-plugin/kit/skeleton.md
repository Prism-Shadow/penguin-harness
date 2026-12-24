# Skeleton

Shapes that hold the layout while content loads, so nothing jumps when it arrives.

Import from `@prismshadow/penguin-kit`: `Skeleton`.

## Usage

```tsx
import { Skeleton } from "@prismshadow/penguin-kit"
```

```tsx
<Skeleton className="h-[20px] w-[100px] rounded-full" />
```

## A whole example

```tsx
import { Skeleton } from "@prismshadow/penguin-kit"

// A session list while it loads: per row a status dot, the title, its project and model, and the time.
const titles = ["w-48", "w-36", "w-52"]

export function SkeletonDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col divide-y rounded-xl border">
      {titles.map((width) => (
        <div key={width} className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="size-2 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className={`h-4 max-w-full ${width}`} />
            <Skeleton className="h-3 w-28" />
          </div>
          <Skeleton className="h-3 w-8 shrink-0" />
        </div>
      ))}
    </div>
  )
}
```
