"use client"

import * as React from "react"

import { Toggle } from "@prismshadow/penguin-kit"

const parts = ["System prompt", "Tools of the connected servers, with their descriptions", "Messages"]

export default function ToggleAlign() {
  const [pinned, setPinned] = React.useState(parts[0])
  return (
    <div className="flex w-full max-w-56 flex-col">
      {parts.map((part) => (
        <Toggle key={part} size="xs" align="start" pressed={pinned === part} onPressedChange={() => setPinned(part)}>
          {part}
        </Toggle>
      ))}
    </div>
  )
}
