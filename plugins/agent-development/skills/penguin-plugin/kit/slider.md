# Slider

Set a number in a range by dragging, such as volume or temperature.

Import from `@prismshadow/penguin-kit`: `Slider`.

## Props

- **Slider** `defaultValue?: number | readonly number[]`, `disabled?: boolean`, `format?: NumberFormatOptions`, `locale?: Locale | readonly (string | Locale)[] | string`, `max?: number`, `min?: number`, `minStepsBetweenValues?: number`, `name?: string`, `form?: string`, `orientation?: "horizontal" | "vertical"`, `step?: number`, `largeStep?: number`, `thumbAlignment?: "center" | "edge" | "edge-client-only"`, `thumbCollisionBehavior?: "none" | "push" | "swap"`, `value?: number | readonly number[]`, `onValueChange?: (value: number | readonly number[]) => void`, `onValueCommitted?: (value: number | readonly number[]) => void`, `aria-valuetext?: string`, `getAriaLabel?: (index: number) => string`, `getAriaValueText?: (formattedValue: string, value: number, index: number) => string`, `scrollsPage?: boolean`

## Usage

```tsx
import { Slider } from "@prismshadow/penguin-kit"
```

```tsx
<Slider defaultValue={[33]} max={100} step={1} />
```

## A whole example

```tsx
import { Slider } from "@prismshadow/penguin-kit"

export function SliderMultiple() {
  return (
    <Slider
      aria-label="Threshold"
      defaultValue={[10, 20, 70]}
      max={100}
      step={10}
      className="mx-auto w-full max-w-xs"
    />
  )
}
```
