# Spinner

Shows that something is loading, inline or in a button.

Import from `@prismshadow/penguin-kit`: `LoadingDots`, `Spinner`.

## Usage

```tsx
import { Spinner } from "@prismshadow/penguin-kit"
```

```tsx
<Spinner />
```

## A whole example

```tsx
import { Spinner } from "@prismshadow/penguin-kit"

export function SpinnerSize() {
  return (
    <div className="flex items-center gap-6">
      <Spinner className="size-3" />
      <Spinner className="size-4" />
      <Spinner className="size-6" />
      <Spinner className="size-8" />
    </div>
  )
}
```
