"use client"

import * as React from "react"
import { EmojiPicker, EmojiPickerContent, EmojiPickerFooter, EmojiPickerSearch } from "@prismshadow/penguin-kit"

export function EmojiPickerDemo() {
  const [picked, setPicked] = React.useState<string | null>(null)
  return (
    <div className="flex flex-col items-center gap-3">
      <EmojiPicker className="border shadow-md" onEmojiSelect={({ emoji }) => setPicked(emoji)}>
        <EmojiPickerSearch />
        <EmojiPickerContent />
        <EmojiPickerFooter />
      </EmojiPicker>
      <p className="text-sm text-muted-foreground">{picked ? `Picked ${picked}` : "Pick an emoji"}</p>
    </div>
  )
}
