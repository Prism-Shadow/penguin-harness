# Emoji Picker

Search or browse emoji, with skin tones, in the page’s language.

Import from `@prismshadow/penguin-kit`: `EmojiPicker`, `EmojiPickerSearch`, `EmojiPickerContent`, `EmojiPickerFooter`.

## Usage

```tsx
import {
  EmojiPicker,
  EmojiPickerContent,
  EmojiPickerFooter,
  EmojiPickerSearch,
} from "@prismshadow/penguin-kit"
```

```tsx fragment
<EmojiPicker onEmojiSelect={({ emoji }) => setIcon(emoji)}>
  <EmojiPickerSearch />
  <EmojiPickerContent />
  <EmojiPickerFooter />
</EmojiPicker>
```

## Composition

```text
EmojiPicker
├── EmojiPickerSearch
├── EmojiPickerContent
└── EmojiPickerFooter
```

## A whole example

```tsx
import { EmojiPicker, EmojiPickerContent, EmojiPickerFooter, EmojiPickerSearch } from "@prismshadow/penguin-kit"

export function EmojiPickerDemo() {
  return (
    <EmojiPicker className="border">
      <EmojiPickerSearch />
      <EmojiPickerContent />
      <EmojiPickerFooter />
    </EmojiPicker>
  )
}
```
