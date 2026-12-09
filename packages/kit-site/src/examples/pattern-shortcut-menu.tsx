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
  { label: "New session", hotkey: "alt+mod+n" },
  { label: "Search", hotkey: "alt+mod+s" },
  { label: "Toggle sidebar", hotkey: "mod+b" },
]

// aria-keyshortcuts names keys the way KeyboardEvent.key does: Meta for ⌘ (a Mac) stands in for "mod" here.
const ariaKeys = (hotkey: string) =>
  hotkey
    .split("+")
    .map((k) => (k === "mod" ? "Meta" : k[0].toUpperCase() + k.slice(1)))
    .join("+")

export function PatternShortcutMenu() {
  const [last, setLast] = React.useState("")
  // ⌘ on Apple devices, Ctrl elsewhere: one list, printed for the platform it runs on. Apple
  // writes its symbols with no separator (⌥⌘S); other platforms join the keys with a plus.
  const keys = (hotkey: string) => {
    const parts = formatHotkey(hotkey)
    return parts.join(parts.some((k) => "⌘⌥⇧⌃".includes(k)) ? "" : "+")
  }
  return (
    <div className="flex flex-col items-center gap-3">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline">Session</Button>} />
        <DropdownMenuContent className="w-52">
          {actions.map((a) => (
            <DropdownMenuItem key={a.label} onClick={() => setLast(a.label)} aria-keyshortcuts={ariaKeys(a.hotkey)}>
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
