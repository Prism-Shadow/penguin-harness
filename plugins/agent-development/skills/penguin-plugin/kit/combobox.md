# Combobox

A field that filters a long list as the person types, such as models or machines.

Import from `@prismshadow/penguin-kit`: `Combobox`, `ComboboxInput`, `ComboboxContent`, `ComboboxList`, `ComboboxItem`, `ComboboxGroup`, `ComboboxLabel`, `ComboboxCollection`, `ComboboxEmpty`, `ComboboxSeparator`, `ComboboxChips`, `ComboboxChip`, `ComboboxChipsInput`, `ComboboxTrigger`, `ComboboxValue`, `useComboboxAnchor`, `ComboboxClear`.

## Props

- **Combobox** `form?: string`, `filter?`, `id?: string`, `disabled?: boolean`, `name?: string`, `modal?: boolean`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `readOnly?: boolean`, `required?: boolean`, `inputRef?`, `inline?: boolean`, `grid?: boolean`, `locale?: Locale | readonly (string | Locale)[] | string`, `openOnInputClick?: boolean`, `loopFocus?: boolean`, `inputValue?: number | readonly string[] | string`, `defaultInputValue?: number | readonly string[] | string`, `items?: ComboboxItemCollection<Item, Value> | readonly Group<any>[] | readonly any[]`, `filteredItems?: readonly Group<Item>[] | readonly Item[]`, `virtualized?: boolean`, `limit?: number`, `multiple?: Multiple`, `autoComplete?: string`, `autoHighlight?: boolean`, `highlightItemOnHover?: boolean`, `itemToStringLabel?: (itemValue: Value) => string`, `itemToStringValue?: (itemValue: Value) => string`, `isItemEqualToValue?: (itemValue: Value, value: Value) => boolean`, `defaultValue?: ComboboxInputValue<Value, Multiple>`, `onOpenChange?: (open: boolean) => void`, `onInputValueChange?: (inputValue: string) => void`, `onItemHighlighted?: (highlightedValue: Value | undefined) => void`, `value?: ComboboxInputValue<Value, Multiple>`, `onValueChange?`
- **ComboboxInput** `disabled?: boolean`, `showTrigger?: boolean`, `showClear?: boolean`
- **ComboboxContent** `initialFocus?`, `finalFocus?`, `anchor?`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`
- **ComboboxItem** `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `index?: number`, `value?: any`, `disabled?: boolean`
- **ComboboxGroup** `items?: readonly any[]`
- **ComboboxSeparator** `orientation?: "horizontal" | "vertical"`
- **ComboboxChip** `showRemove?: boolean`
- **ComboboxChipsInput** `disabled?: boolean`
- **ComboboxTrigger** `disabled?: boolean`
- **ComboboxValue** `placeholder?`
- **ComboboxClear** `disabled?: boolean`, `keepMounted?: boolean`

## Usage

```tsx
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@prismshadow/penguin-kit"
```

```tsx
const models = ["Claude Sonnet 5.5", "Claude Opus 5.5", "GPT-5", "Gemini 2.5 Pro"]

export function ExampleCombobox() {
  return (
    <Combobox items={models}>
      <ComboboxInput placeholder="Select a model" />
      <ComboboxContent>
        <ComboboxEmpty>No models found.</ComboboxEmpty>
        <ComboboxList>
          {(item) => (
            <ComboboxItem key={item} value={item}>
              {item}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
```

## Composition

### Simple

A single-line input and a flat list (see Basic).

```text
Combobox
├── ComboboxInput
└── ComboboxContent
    ├── ComboboxEmpty
    └── ComboboxList
        ├── ComboboxItem
        └── ComboboxItem
```

### With chips

Multi-select with `multiple`, chips, and a chips input (see Multiple).

```text
Combobox
├── ComboboxChips
│   ├── ComboboxValue
│   │   └── ComboboxChip
│   └── ComboboxChipsInput
└── ComboboxContent
    ├── ComboboxEmpty
    └── ComboboxList
        ├── ComboboxItem
        └── ComboboxItem
```

### With groups and collection

Nested items per group using `ComboboxCollection` inside each `ComboboxGroup`, with a separator between groups (see Groups).

```text
Combobox
├── ComboboxInput
└── ComboboxContent
    ├── ComboboxEmpty
    └── ComboboxList
        ├── ComboboxGroup
        │   ├── ComboboxLabel
        │   └── ComboboxCollection
        │       ├── ComboboxItem
        │       └── ComboboxItem
        ├── ComboboxSeparator
        └── ComboboxGroup
            ├── ComboboxLabel
            └── ComboboxCollection
                ├── ComboboxItem
                └── ComboboxItem
```

## A whole example

```tsx
import { useState } from "react"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  Field,
  FieldLabel,
} from "@prismshadow/penguin-kit"

type Customer = { id: string; name: string }

/** One customer of many, found by typing. The value is the whole object, or null. */
export function CustomerField({ customers }: { customers: Customer[] }) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  return (
    <Field>
      <FieldLabel htmlFor="customer">Customer</FieldLabel>
      <Combobox
        items={customers}
        value={customer}
        onValueChange={setCustomer}
        itemToStringLabel={(one) => one.name}
        isItemEqualToValue={(one, other) => one.id === other.id}
      >
        <ComboboxInput id="customer" placeholder="Search customers" />
        <ComboboxContent>
          <ComboboxEmpty>No customer matches</ComboboxEmpty>
          <ComboboxList>
            {(one: Customer) => (
              <ComboboxItem key={one.id} value={one}>
                {one.name}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </Field>
  )
}
```
