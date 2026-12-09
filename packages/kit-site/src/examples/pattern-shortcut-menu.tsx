"use client"

import * as React from "react"

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  formatHotkey,
} from "@prismshadow/penguin-kit"

const actions = [
  { label: "New session", hotkey: "shift+mod+o" },
  { label: "Search", hotkey: "mod+k" },
  { label: "Plan mode", hotkey: "shift+tab" },
]

export function PatternShortcutMenu() {
  const [last, setLast] = React.useState("")
  // ⌘ on Apple devices, Ctrl elsewhere: one list, printed for the platform it runs on.
  const keys = (hotkey: string) => formatHotkey(hotkey).join(formatHotkey(hotkey).some((k) => k.length > 1) ? "+" : "")
  return (
    <div className="flex flex-col items-center gap-3">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline">Session</Button>} />
        <DropdownMenuContent className="w-52">
          {actions.map((a) => (
            <DropdownMenuItem key={a.label} onClick={() => setLast(a.label)}>
              {a.label}
              <DropdownMenuShortcut aria-hidden="true">{keys(a.hotkey)}</DropdownMenuShortcut>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <span role="status" className="text-muted-foreground text-sm">
        {last}
      </span>
    </div>
  )
}
