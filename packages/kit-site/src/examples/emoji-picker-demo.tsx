"use client"

import { EmojiPicker, EmojiPickerContent, EmojiPickerFooter, EmojiPickerSearch } from "@prismshadow/penguin-kit"

export function EmojiPickerDemo() {
  return (
    <EmojiPicker className="border shadow-md">
      <EmojiPickerSearch />
      <EmojiPickerContent />
      <EmojiPickerFooter />
    </EmojiPicker>
  )
}
