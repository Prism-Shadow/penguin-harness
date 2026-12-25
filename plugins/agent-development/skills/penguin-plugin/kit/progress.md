# Progress

How far a task with a known end has got, such as an upload or an install.

Import from `@prismshadow/penguin-kit`: `Progress`, `ProgressTrack`, `ProgressIndicator`, `ProgressLabel`, `ProgressValue`.

## Props

- **Progress** `aria-valuetext?: string`, `format?: NumberFormatOptions`, `getAriaValueText?: (formattedValue: string, value: number | null) => string`, `locale?: Locale | readonly (string | Locale)[] | string`, `max?: number`, `min?: number`, `value: number`, `variant?: "default" | "destructive" | "success" | "warning"`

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
import { Progress, ProgressLabel } from "@prismshadow/penguin-kit"

export function ProgressVariant() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-5">
      <Progress value={100} variant="success">
        <ProgressLabel>Backup, finished</ProgressLabel>
      </Progress>
      <Progress value={86} variant="warning">
        <ProgressLabel>Disk, nearly full</ProgressLabel>
      </Progress>
      <Progress value={98} variant="destructive">
        <ProgressLabel>Memory, too full</ProgressLabel>
      </Progress>
    </div>
  )
}
```
