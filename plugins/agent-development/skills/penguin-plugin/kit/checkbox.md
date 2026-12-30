# Checkbox

Turns one option on or off, or picks several from a list.

Import from `@prismshadow/penguin-kit`: `Checkbox`.

## Props

- **Checkbox** `id?: string`, `name?: string`, `form?: string`, `checked?: boolean`, `defaultChecked?: boolean`, `disabled?: boolean`, `onCheckedChange?`, `readOnly?: boolean`, `required?: boolean`, `indeterminate?: boolean`, `inputRef?`, `parent?: boolean`, `uncheckedValue?: string`, `value?: string`

## Usage

```tsx
import { Checkbox } from "@prismshadow/penguin-kit"
```

```tsx
<Checkbox />
```

## A whole example

```tsx
import {
  Checkbox,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
  Label,
} from "@prismshadow/penguin-kit"

export default function CheckboxDemo() {
  return (
    <FieldGroup className="max-w-sm">
      <Field orientation="horizontal">
        <Checkbox id="terms-checkbox" name="terms-checkbox" />
        <Label htmlFor="terms-checkbox">Allow web search</Label>
      </Field>
      <Field orientation="horizontal">
        <Checkbox
          id="terms-checkbox-2"
          name="terms-checkbox-2"
          defaultChecked
        />
        <FieldContent>
          <FieldLabel htmlFor="terms-checkbox-2">
            Run shell commands
          </FieldLabel>
          <FieldDescription>Each command still asks for approval.</FieldDescription>
        </FieldContent>
      </Field>
      <Field orientation="horizontal" data-disabled>
        <Checkbox id="toggle-checkbox" name="toggle-checkbox" disabled />
        <FieldLabel htmlFor="toggle-checkbox">Use GPU runners</FieldLabel>
      </Field>
      <FieldLabel>
        <Field orientation="horizontal">
          <Checkbox id="toggle-checkbox-2" name="toggle-checkbox-2" />
          <FieldContent>
            <FieldTitle>Notify me when a run finishes</FieldTitle>
          </FieldContent>
        </Field>
      </FieldLabel>
    </FieldGroup>
  )
}
```
