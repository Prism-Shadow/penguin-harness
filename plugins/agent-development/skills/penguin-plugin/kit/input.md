# Input

A one-line text box.

Import from `@prismshadow/penguin-kit`: `Input`.

## Usage

```tsx
import { Input } from "@prismshadow/penguin-kit"
```

```tsx
<Input />
```

Set `data-size="sm"` for the 28px toolbar size with 13px text; below the `md` breakpoint the text stays 16px so iOS doesn’t zoom on focus. It is an attribute and not a prop, because `size` on an `<input>` is the native numeric attribute.

## A whole example

```tsx
import { Field, FieldDescription, FieldLabel, Input } from "@prismshadow/penguin-kit"

export function InputDemo() {
  return (
    <Field>
      <FieldLabel htmlFor="input-demo-base-url">Base URL</FieldLabel>
      <Input id="input-demo-base-url" type="url" placeholder="https://…" />
      <FieldDescription>Used by every session in this Project.</FieldDescription>
    </Field>
  )
}
```
