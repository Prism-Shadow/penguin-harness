# Radio Group

Pick exactly one of a few options that should all stay in view.

Import from `@prismshadow/penguin-kit`: `RadioGroup`, `RadioGroupItem`.

## Props

- **RadioGroup** `disabled?: boolean`, `readOnly?: boolean`, `required?: boolean`, `name?: string`, `form?: string`, `value?: any`, `defaultValue?: any`, `onValueChange?`, `inputRef?`
- **RadioGroupItem** `value: any`, `disabled?: boolean`, `required?: boolean`, `readOnly?: boolean`, `inputRef?`

## Usage

```tsx
import { Label } from "@prismshadow/penguin-kit"
import { RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"
```

```tsx
<RadioGroup defaultValue="default">
  <div className="flex items-center gap-3">
    <RadioGroupItem value="default" id="density-default" />
    <Label htmlFor="density-default">Default</Label>
  </div>
  <div className="flex items-center gap-3">
    <RadioGroupItem value="compact" id="density-compact" />
    <Label htmlFor="density-compact">Compact</Label>
  </div>
</RadioGroup>
```

## Composition

Use the following composition to build a `RadioGroup`:

```text
RadioGroup
├── RadioGroupItem
└── RadioGroupItem
```

## A whole example

```tsx
import { Label, RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

export function RadioGroupDemo() {
  return (
    <RadioGroup defaultValue="comfortable" className="w-fit">
      <div className="flex items-center gap-3">
        <RadioGroupItem value="default" id="r1" />
        <Label htmlFor="r1">Default</Label>
      </div>
      <div className="flex items-center gap-3">
        <RadioGroupItem value="comfortable" id="r2" />
        <Label htmlFor="r2">Comfortable</Label>
      </div>
      <div className="flex items-center gap-3">
        <RadioGroupItem value="compact" id="r3" />
        <Label htmlFor="r3">Compact</Label>
      </div>
    </RadioGroup>
  )
}
```
