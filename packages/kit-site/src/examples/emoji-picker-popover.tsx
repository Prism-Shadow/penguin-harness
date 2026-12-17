"use client"

import * as React from "react"
import { SmilePlusIcon } from "lucide-react"
import {
  Button,
  EmojiPicker,
  EmojiPickerContent,
  EmojiPickerFooter,
  EmojiPickerSearch,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

export function EmojiPickerPopover() {
  const [open, setOpen] = React.useState(false)
  const [icon, setIcon] = React.useState("🐧")
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" />}>
        <span className="text-base leading-none">{icon}</span>
        Agent icon
        <SmilePlusIcon />
      </PopoverTrigger>
      <PopoverContent className="w-fit p-0">
        <EmojiPicker
          className="h-80"
          onEmojiSelect={({ emoji }) => {
            setIcon(emoji)
            setOpen(false)
          }}
        >
          <EmojiPickerSearch />
          <EmojiPickerContent />
          <EmojiPickerFooter />
        </EmojiPicker>
      </PopoverContent>
    </Popover>
  )
}
