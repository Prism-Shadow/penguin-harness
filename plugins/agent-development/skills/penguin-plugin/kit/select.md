# Select

Pick one value from a list behind a button, when there are too many to show.

Import from `@prismshadow/penguin-kit`: `Select`, `SelectContent`, `SelectGroup`, `SelectItem`, `SelectLabel`, `SelectScrollDownButton`, `SelectScrollUpButton`, `SelectSeparator`, `SelectTrigger`, `SelectValue`.

## Props

- **Select** `inputRef?`, `name?: string`, `form?: string`, `autoComplete?: string`, `id?: string`, `required?: boolean`, `readOnly?: boolean`, `disabled?: boolean`, `multiple?: Multiple`, `highlightItemOnHover?: boolean`, `onItemHighlighted?: (itemValue: Value | undefined) => void`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `open?: boolean`, `modal?: boolean`, `items?`, `itemToStringLabel?: (itemValue: Value) => string`, `itemToStringValue?: (itemValue: Value) => string`, `isItemEqualToValue?: (itemValue: Value, value: Value) => boolean`, `defaultValue?: SelectInputValue<Value, Multiple>`, `value?: SelectInputValue<Value, Multiple>`, `onValueChange?`
- **SelectContent** `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `collisionPadding?`, `finalFocus?`, `alignItemWithTrigger?: boolean`
- **SelectItem** `value?: any`, `disabled?: boolean`, `label?: string`
- **SelectScrollDownButton** `keepMounted?: boolean`
- **SelectScrollUpButton** `keepMounted?: boolean`
- **SelectSeparator** `orientation?: "horizontal" | "vertical"`
- **SelectTrigger** `size?: "default" | "sm"`, `wrap?: boolean`, `variant?: "default" | "plain"`, `disabled?: boolean`
- **SelectValue** `placeholder?`

## Usage

```tsx
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Field,
  FieldLabel,
} from "@prismshadow/penguin-kit"
```

```tsx
const items = [
  { label: "This machine", value: "local" },
  { label: "build-box-02", value: "build-box-02" },
  { label: "gpu-runner", value: "gpu-runner" },
]

<Select items={items}>
  <SelectTrigger className="w-44">
    <SelectValue placeholder="Choose a machine" />
  </SelectTrigger>
  <SelectContent>
    <SelectGroup>
      {items.map((item) => (
        <SelectItem key={item.value} value={item.value}>
          {item.label}
        </SelectItem>
      ))}
    </SelectGroup>
  </SelectContent>
</Select>
```

As it closes, the focus goes to its own trigger. For a picker beside a message box use a [Popover](popover.md), which gives it back to the box.

## Composition

Use the following composition to build a `Select`:

```text
Select
├── SelectTrigger
│   └── SelectValue
└── SelectContent
    ├── SelectGroup
    │   ├── SelectLabel
    │   ├── SelectItem
    │   └── SelectItem
    ├── SelectSeparator
    └── SelectGroup
        ├── SelectLabel
        ├── SelectItem
        └── SelectItem
```

## A whole example

```tsx
import {
  InsetGroup,
  InsetGroupContent,
  Item,
  ItemActions,
  ItemContent,
  ItemTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

const themes = [
  { label: "Match the system", value: "system" },
  { label: "Light", value: "light" },
  { label: "Dark", value: "dark" },
]

export function SelectPlain() {
  return (
    <InsetGroup className="w-full max-w-md">
      <InsetGroupContent>
        <Item>
          <ItemContent>
            <ItemTitle id="select-plain-theme">Theme</ItemTitle>
          </ItemContent>
          <ItemActions>
            <Select items={themes} defaultValue="system">
              <SelectTrigger variant="plain" aria-labelledby="select-plain-theme">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {themes.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ItemActions>
        </Item>
      </InsetGroupContent>
    </InsetGroup>
  )
}
```
