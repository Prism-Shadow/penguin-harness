# Editable Text

Text that turns into a text box in place when pressed.

Import from `@prismshadow/penguin-kit`: `EditableText`.

## Props

- **EditableText** `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `editing?: boolean`, `defaultEditing?: boolean`, `onEditingChange?: (editing: boolean) => void`, `placeholder?: string`, `disabled?: boolean`, `allowEmpty?: boolean`, `maxLength?: number`

## Usage

```tsx
import { EditableText } from "@prismshadow/penguin-kit"
```

```tsx
<EditableText
  defaultValue="Migrate settings forms to Field"
  onValueChange={(title) => console.log(title)}
  aria-label="Chat title"
/>
```

## A whole example

```tsx
import { EditableText } from "@prismshadow/penguin-kit"

export default function EditableTextPlaceholder() {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <EditableText placeholder="Add a description" aria-label="Description" />
      <EditableText defaultValue="Locked by your organization" disabled />
    </div>
  )
}
```
