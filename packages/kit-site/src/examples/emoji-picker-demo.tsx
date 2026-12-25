"use client"

import { EmojiPicker, EmojiPickerContent, EmojiPickerFooter, EmojiPickerSearch } from "@prismshadow/penguin-kit"

export function EmojiPickerDemo() {
  return (
    <EmojiPicker>
      <EmojiPickerSearch />
      <EmojiPickerContent />
      <EmojiPickerFooter />
    </EmojiPicker>
  )
}
