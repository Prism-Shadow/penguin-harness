# Tag Input

A text box that turns what is typed into removable tags.

Import from `@prismshadow/penguin-kit`: `TagInput`, `TagInputItem`.

## Props

- **TagInput** `value?: string[]`, `defaultValue?: string[]`, `onValueChange?: (value: string[]) => void`, `validate?: (tag: string, tags: string[]) => boolean`, `max?: number`
- **TagInputItem** `onRemove?: () => void`, `removeLabel?: string`, `disabled?: boolean`

## Usage

```tsx
import { TagInput } from "@prismshadow/penguin-kit"
```

```tsx
<TagInput defaultValue={["kit", "web"]} placeholder="Add a label…" />
```

Enter, a comma or Tab adds what is typed as a tag; in an empty box Tab moves focus as usual, and Backspace removes the last tag. A pasted list splits on commas and new lines. A duplicate, or a tag that `validate` refuses, stays in the box to be fixed.

`id`, `aria-*`, `placeholder` and `name` go to the text box, so `FieldLabel htmlFor` works; with `name`, each tag is sent as its own form value. To pick from a known list, use a [multiple Combobox](combobox.md).

## A whole example

```tsx
import { Field, FieldDescription, FieldLabel, TagInput } from "@prismshadow/penguin-kit"

// The packages the Field migration changes.
export default function TagInputDemo() {
  return (
    <Field className="max-w-sm">
      <FieldLabel htmlFor="labels">Labels</FieldLabel>
      <TagInput id="labels" defaultValue={["kit", "web"]} placeholder="Add a label…" />
      {/* copy-ignore-next-line 36: the keys that add a label, not a definition */}
      <FieldDescription>Press Enter or a comma to add a label.</FieldDescription>
    </Field>
  )
}
```
