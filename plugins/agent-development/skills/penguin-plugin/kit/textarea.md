# Textarea

Multi-line text input, such as a prompt or a commit message.

Import from `@prismshadow/penguin-kit`: `Textarea`.

## Usage

```tsx
import { Textarea } from "@prismshadow/penguin-kit"
```

```tsx
<Textarea />
```

## A whole example

```tsx
import { Field, FieldLabel, Textarea } from "@prismshadow/penguin-kit"

export function TextareaDisabled() {
  return (
    <Field data-disabled>
      <FieldLabel htmlFor="textarea-disabled">Message</FieldLabel>
      <Textarea
        id="textarea-disabled"
        placeholder="Reply to the agent…"
        disabled
      />
    </Field>
  )
}
```
