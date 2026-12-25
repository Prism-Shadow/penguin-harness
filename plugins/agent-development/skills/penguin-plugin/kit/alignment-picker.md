# Alignment Picker

Nine points to choose where a picture stands in its box.

Import from `@prismshadow/penguin-kit`: `AlignmentPicker`, `ALIGNMENTS`.

## Props

- **AlignmentPicker** `form?: string`, `disabled?: boolean`, `name?: string`, `readOnly?: boolean`, `required?: boolean`, `inputRef?`, `value`, `onValueChange`, `getLabel`

## Usage

```tsx
import { AlignmentPicker } from "@prismshadow/penguin-kit"
```

```tsx fragment
<AlignmentPicker
  aria-label="Picture position"
  value={position}
  onValueChange={setPosition}
  getLabel={(point) => names[point]}
/>
```

The left and right arrow keys go through the points; up and down go through the rows.

## A whole example

```tsx
import { useState } from "react"
import { AlignmentPicker, type Alignment } from "@prismshadow/penguin-kit"

const names: Record<Alignment, string> = {
  "left top": "Top left",
  "center top": "Top",
  "right top": "Top right",
  "left center": "Left",
  "center center": "Center",
  "right center": "Right",
  "left bottom": "Bottom left",
  "center bottom": "Bottom",
  "right bottom": "Bottom right",
}

export default function AlignmentPickerDemo() {
  const [at, setAt] = useState<Alignment>("center center")
  return (
    <div className="flex items-center gap-4 text-sm">
      <AlignmentPicker
        aria-label="Picture position"
        value={at}
        onValueChange={setAt}
        getLabel={(point) => names[point]}
      />
      <span className="w-24 text-muted-foreground">{names[at]}</span>
    </div>
  )
}
```
