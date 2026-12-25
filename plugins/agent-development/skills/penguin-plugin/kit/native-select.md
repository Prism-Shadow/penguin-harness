# Native Select

The browser’s own select, styled like the kit.

Import from `@prismshadow/penguin-kit`: `NativeSelect`, `NativeSelectOptGroup`, `NativeSelectOption`.

## Props

- **NativeSelect** `size?: "default" | "sm"`

## Usage

```tsx
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@prismshadow/penguin-kit"
```

```tsx
<NativeSelect>
  <NativeSelectOption value="">Choose a model</NativeSelectOption>
  <NativeSelectOption value="claude-opus-5-5">Claude Opus 5.5</NativeSelectOption>
  <NativeSelectOption value="claude-sonnet-5-5">Claude Sonnet 5.5</NativeSelectOption>
  <NativeSelectOption value="claude-haiku-5-5">Claude Haiku 5.5</NativeSelectOption>
</NativeSelect>
```

## Composition

### Simple

Options placed directly under `NativeSelect` (no `NativeSelectOptGroup`).

```text
NativeSelect
├── NativeSelectOption
├── NativeSelectOption
├── NativeSelectOption
└── NativeSelectOption
```

### With Groups

```text
NativeSelect
├── NativeSelectOptGroup
│   ├── NativeSelectOption
│   └── NativeSelectOption
└── NativeSelectOptGroup
    ├── NativeSelectOption
    └── NativeSelectOption
```

## A whole example

```tsx
import { Field, FieldLabel, NativeSelect, NativeSelectOption } from "@prismshadow/penguin-kit"

export default function NativeSelectDemo() {
  return (
    <Field className="w-48">
      <FieldLabel htmlFor="native-select-effort">Thinking level</FieldLabel>
      <NativeSelect id="native-select-effort" defaultValue="medium">
        <NativeSelectOption value="low">Low</NativeSelectOption>
        <NativeSelectOption value="medium">Medium</NativeSelectOption>
        <NativeSelectOption value="high">High</NativeSelectOption>
      </NativeSelect>
    </Field>
  )
}
```
