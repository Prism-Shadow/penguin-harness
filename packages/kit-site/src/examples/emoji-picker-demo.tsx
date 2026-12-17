"use client"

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
