# Rating

A row of stars for a score, five by default.

Import from `@prismshadow/penguin-kit`: `Rating`, `ratingVariants`.

## Props

- **Rating** `form?: string`, `disabled?: boolean`, `name?: string`, `readOnly?: boolean`, `required?: boolean`, `inputRef?`, `size?: "default" | "lg" | "sm"`, `value?: number`, `defaultValue?: number`, `onValueChange?: (value: number) => void`, `max?: number`, `icon?: ReactElement<unknown, string | JSXElementConstructor<any>>`

## Usage

```tsx
import { Rating } from "@prismshadow/penguin-kit"
```

```tsx
<Rating defaultValue={4} aria-label="Rate this answer" />
```

The arrow keys change the score and hovering previews it. Screen readers announce each star as “3 of 5”. The value is `0` until a score is picked.

## A whole example

```tsx
import { HeartIcon } from "lucide-react"

import { Rating } from "@prismshadow/penguin-kit"

export default function RatingSizes() {
  return (
    <div className="flex flex-col items-center gap-3">
      <Rating size="sm" defaultValue={3} aria-label="Small" />
      <Rating defaultValue={3} aria-label="Default" />
      <Rating size="lg" defaultValue={3} aria-label="Large" />
      <Rating defaultValue={2} max={3} icon={<HeartIcon />} aria-label="Hearts" />
    </div>
  )
}
```
