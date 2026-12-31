# Color Picker

Picks a color from an area, a hue slider, a hex box or preset swatches.

Import from `@prismshadow/penguin-kit`: `ColorPicker`, `ColorPickerArea`, `ColorPickerContent`, `ColorPickerHue`, `ColorPickerInput`, `ColorPickerTrigger`, `ColorSwatch`, `ColorSwatches`, `hexToHsv`, `hsvToHex`, `normalizeHex`.

## Props

- **ColorPicker** `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `disabled?: boolean`, `defaultOpen?: boolean`, `open?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `modal?: "trap-focus" | boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **ColorPickerContent** `animateSize?: boolean`, `variant?: "default" | "surface"`, `anchor?`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `collisionPadding?`, `collisionAvoidance?: SideFlipMode | SideShiftMode`, `initialFocus?`, `finalFocus?`
- **ColorPickerHue** `defaultValue?: number | readonly number[]`, `disabled?: boolean`, `format?: NumberFormatOptions`, `locale?: Locale | readonly (string | Locale)[] | string`, `max?: number`, `min?: number`, `minStepsBetweenValues?: number`, `name?: string`, `form?: string`, `orientation?: "horizontal" | "vertical"`, `step?: number`, `largeStep?: number`, `thumbAlignment?: "center" | "edge" | "edge-client-only"`, `thumbCollisionBehavior?: "none" | "push" | "swap"`, `onValueCommitted?: (value: number | readonly number[]) => void`
- **ColorPickerTrigger** `payload?: unknown`, `id?: string`, `openOnHover?: boolean`, `delay?: number`, `closeDelay?: number`
- **ColorSwatch** `color?: string`, `value: any`, `disabled?: boolean`, `required?: boolean`, `readOnly?: boolean`, `inputRef?`
- **ColorSwatches** `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `disabled?: boolean`, `readOnly?: boolean`, `required?: boolean`, `name?: string`, `form?: string`, `inputRef?`

## Usage

```tsx
import { ColorPicker, ColorPickerContent, ColorPickerTrigger } from "@prismshadow/penguin-kit"
```

```tsx
<ColorPicker defaultValue="#3b82f6" onValueChange={(color) => console.log(color)}>
  <ColorPickerTrigger aria-label="Label color" />
  <ColorPickerContent />
</ColorPicker>
```

The value is a lowercase `#rrggbb` string. `ColorPicker` takes the props of [`Popover`](popover.md), such as `open` and `onOpenChange`.

## Composition

```text
ColorPicker
├── ColorPickerTrigger
└── ColorPickerContent
    ├── ColorPickerArea
    ├── ColorPickerHue
    ├── ColorPickerInput
    └── ColorSwatches (optional)
        └── ColorSwatch
```

## A whole example

```tsx
import { ColorPicker, ColorPickerContent, ColorPickerTrigger } from "@prismshadow/penguin-kit"

export default function ColorPickerDemo() {
  return (
    <div className="w-60">
      <ColorPicker defaultValue="#3b82f6" defaultOpen modal={false}>
        <ColorPickerTrigger aria-label="Label color" />
        <ColorPickerContent initialFocus={false} />
      </ColorPicker>
    </div>
  )
}
```
