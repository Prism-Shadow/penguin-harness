# Label

A control’s name, which clicks through to the control.

Import from `@prismshadow/penguin-kit`: `Label`.

## Usage

```tsx
import { Label, Field, FieldLabel, Input } from "@prismshadow/penguin-kit"
```

```tsx
<Label htmlFor="email">Your email address</Label>
```

## A whole example

```tsx
import { Checkbox, Label } from "@prismshadow/penguin-kit"

export default function LabelDemo() {
  return (
    <div className="flex gap-2">
      <Checkbox id="ask-commands" />
      <Label htmlFor="ask-commands">Ask before running commands</Label>
    </div>
  )
}
```
