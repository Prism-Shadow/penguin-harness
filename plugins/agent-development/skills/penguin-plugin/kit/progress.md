# Progress

How far a task with a known end has got, such as an upload or an install.

Import from `@prismshadow/penguin-kit`: `Progress`, `ProgressTrack`, `ProgressIndicator`, `ProgressLabel`, `ProgressValue`.

## Props

- **Progress** `aria-valuetext?: string`, `format?: NumberFormatOptions`, `getAriaValueText?: (formattedValue: string, value: number | null) => string`, `locale?: Locale | readonly (string | Locale)[] | string`, `max?: number`, `min?: number`, `value: number`

## Usage

```tsx
import { Progress } from "@prismshadow/penguin-kit"
```

```tsx
<Progress value={33} />
```

## Composition

### With Label and Value

Use `ProgressLabel` and `ProgressValue` to add a label and value display.

```tsx
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@prismshadow/penguin-kit"

<Progress value={64} className="w-full max-w-sm">
  <ProgressLabel>Downloading 0.2.20</ProgressLabel>
  <ProgressValue />
</Progress>
```

```text
Progress
├── ProgressLabel
├── ProgressValue
└── ProgressTrack
    └── ProgressIndicator
```

## A whole example

```tsx
import * as React from "react"

import { Progress, Slider } from "@prismshadow/penguin-kit"

export function ProgressControlled() {
  const [value, setValue] = React.useState(50)

  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <Progress value={value} aria-label="Progress" className="w-full" />
      <Slider
        aria-label="Set progress"
        value={value}
        onValueChange={(value) => setValue(value as number)}
        min={0}
        max={100}
        step={1}
      />
    </div>
  )
}
```
