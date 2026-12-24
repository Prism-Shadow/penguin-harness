# Segmented

A 2- to 5-way choice drawn as one control, with the chosen option raised.

Import from `@prismshadow/penguin-kit`: `Segmented`, `SegmentedItem`, `segmentedVariants`.

## Props

- **Segmented** `form?: string`, `disabled?: boolean`, `name?: string`, `readOnly?: boolean`, `required?: boolean`, `inputRef?`, `size?: "default" | "lg" | "sm"`, `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`
- **SegmentedItem** `value: string`, `disabled?: boolean`, `required?: boolean`, `readOnly?: boolean`, `inputRef?`

## Usage

```tsx
import { Segmented, SegmentedItem } from "@prismshadow/penguin-kit"
```

```tsx
<Segmented defaultValue="system" aria-label="Theme">
  <SegmentedItem value="light">Light</SegmentedItem>
  <SegmentedItem value="dark">Dark</SegmentedItem>
  <SegmentedItem value="system">System</SegmentedItem>
</Segmented>
```

Use it for a short choice that applies at once, such as a theme or a time range. For panels of content, use [Tabs](tabs.md); for more than five options, a [Select](select.md); for buttons that can all be off, a [Toggle Group](toggle-group.md).

It is a radio group: one tab stop, and the arrow keys move the choice. The chip slides to the chosen option, from a click or an arrow key alike. Name it with `aria-label`.

## A whole example

```tsx
import { Segmented, SegmentedItem } from "@prismshadow/penguin-kit"

export default function SegmentedDemo() {
  return (
    <Segmented defaultValue="system" aria-label="Theme">
      <SegmentedItem value="light">Light</SegmentedItem>
      <SegmentedItem value="dark">Dark</SegmentedItem>
      <SegmentedItem value="system">System</SegmentedItem>
    </Segmented>
  )
}
```
