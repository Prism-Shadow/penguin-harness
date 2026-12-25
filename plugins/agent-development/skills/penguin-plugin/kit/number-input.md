# Number Input

A number box with minus and plus buttons, keyboard stepping and an optional unit.

Import from `@prismshadow/penguin-kit`: `NumberInput`, `NumberInputDecrement`, `NumberInputGroup`, `NumberInputIncrement`, `NumberInputInput`, `NumberInputScrubArea`, `NumberInputUnit`.

## Props

- **NumberInput** `id?: string`, `min?: number`, `max?: number`, `allowOutOfRange?: boolean`, `smallStep?: number`, `step?: "any" | number`, `largeStep?: number`, `required?: boolean`, `disabled?: boolean`, `readOnly?: boolean`, `name?: string`, `form?: string`, `value?: number`, `defaultValue?: number`, `allowWheelScrub?: boolean`, `snapOnStep?: boolean`, `format?: NumberFormatOptions`, `onValueChange?: (value: number | null) => void`, `onValueCommitted?: (value: number | null) => void`, `locale?: Locale | readonly (string | Locale)[] | string`, `inputRef?`, `placeholder?: string`
- **NumberInputInput** `aria-roledescription?: string`
- **NumberInputScrubArea** `direction?: "horizontal" | "vertical"`, `pixelSensitivity?: number`, `teleportDistance?: number`

## Usage

```tsx
import {
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
} from "@prismshadow/penguin-kit"
```

```tsx
<NumberInput defaultValue={50} min={1} max={100} aria-label="Max turns" />
```

Built on Base UI’s [Number Field](https://base-ui.com/react/components/number-field). The value is a number, or `null` when empty, never `undefined`. `↑` and `↓` step by `step`; hold `Shift` (or press `PageUp` and `PageDown`) for `largeStep`, or `Alt` for `smallStep`.

To arrange the parts yourself, pass them as children. Give `NumberInputInput` the `id` that your `FieldLabel htmlFor` points to.

```tsx
<NumberInput defaultValue={50} min={1} max={100}>
  <NumberInputGroup>
    <NumberInputDecrement />
    <NumberInputInput id="max-turns" />
    <NumberInputIncrement />
  </NumberInputGroup>
</NumberInput>
```

## Composition

```text
NumberInput
├── NumberInputScrubArea (optional label you can drag)
└── NumberInputGroup
    ├── NumberInputDecrement
    ├── NumberInputInput
    ├── NumberInputUnit (optional)
    └── NumberInputIncrement
```
