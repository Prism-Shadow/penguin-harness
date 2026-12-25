# Clock Face

A dial that shows a time of day.

Import from `@prismshadow/penguin-kit`: `ClockFace`.

## Props

- **ClockFace** `hour: number`, `minute: number`, `second?: number`, `label: string`

## Usage

```tsx
import { ClockFace } from "@prismshadow/penguin-kit"
```

```tsx
<ClockFace hour={10} minute={8} label="10:08" />
```

## A whole example

```tsx
import { ClockFace } from "@prismshadow/penguin-kit"

export function ClockFaceDemo() {
  return (
    <div className="flex items-center gap-6">
      <ClockFace hour={10} minute={8} label="10:08" />
      <ClockFace hour={18} minute={30} second={12} label="18:30:12" className="size-24" />
    </div>
  )
}
```
