# Color Picker

Picks a color from an area, a hue slider, a hex box or preset swatches.

Import from `@prismshadow/penguin-kit`: `ColorPicker`, `ColorPickerArea`, `ColorPickerContent`, `ColorPickerHue`, `ColorPickerInput`, `ColorPickerTrigger`, `ColorSwatch`, `ColorSwatches`, `hexToHsv`, `hsvToHex`, `normalizeHex`.

## Props

- **ColorPicker** `modal?: "trap-focus" | boolean`, `onOpenChange?: (open: boolean) => void`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `triggerId?: string`, `defaultTriggerId?: string`, `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `disabled?: boolean`
- **ColorPickerContent** `initialFocus?`, `finalFocus?`, `align?: "center" | "end" | "start"`, `anchor?`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`, `collisionAvoidance?: SideFlipMode | SideShiftMode`, `animateSize?: boolean`, `variant?: "default" | "surface"`
- **ColorPickerHue** `defaultValue?: number | readonly number[]`, `form?: string`, `disabled?: boolean`, `name?: string`, `orientation?: "horizontal" | "vertical"`, `max?: number`, `min?: number`, `format?: NumberFormatOptions`, `step?: number`, `locale?: Locale | readonly (string | Locale)[] | string`, `minStepsBetweenValues?: number`, `largeStep?: number`, `thumbAlignment?: "center" | "edge" | "edge-client-only"`, `thumbCollisionBehavior?: "none" | "push" | "swap"`, `onValueCommitted?: (value: number | readonly number[]) => void`
- **ColorPickerTrigger** `id?: string`, `payload?: unknown`, `openOnHover?: boolean`, `delay?: number`, `closeDelay?: number`
- **ColorSwatch** `value: any`, `disabled?: boolean`, `required?: boolean`, `readOnly?: boolean`, `inputRef?`, `color?: string`
- **ColorSwatches** `form?: string`, `disabled?: boolean`, `name?: string`, `readOnly?: boolean`, `required?: boolean`, `inputRef?`, `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`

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
