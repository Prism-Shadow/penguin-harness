# Progress

How far a task with a known end has got, such as an upload or an install.

Import from `@prismshadow/penguin-kit`: `Progress`, `ProgressTrack`, `ProgressIndicator`, `ProgressLabel`, `ProgressValue`.

## Props

- **Progress** `aria-valuetext?: string`, `value: number`, `max?: number`, `min?: number`, `format?: NumberFormatOptions`, `locale?: Locale | readonly (string | Locale)[] | string`, `getAriaValueText?: (formattedValue: string, value: number | null) => string`, `color?: "blue" | "green" | "olive" | "orange" | "pink" | "teal" | "violet"`, `variant?: "default" | "destructive" | "success" | "warning"`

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

## Color

Several bars in one list can each have the `color` of what they count. A bar that stands alone keeps the color of a control that is on. This differs from shadcn/ui.

## A whole example

```tsx
import { Progress, ProgressLabel, ProgressValue } from "@prismshadow/penguin-kit"

export function ProgressColor() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-5">
      <Progress value={62} color="violet">
        <ProgressLabel>Design</ProgressLabel>
        <ProgressValue />
      </Progress>
      <Progress value={38} color="teal">
        <ProgressLabel>Travel</ProgressLabel>
        <ProgressValue />
      </Progress>
    </div>
  )
}
```
