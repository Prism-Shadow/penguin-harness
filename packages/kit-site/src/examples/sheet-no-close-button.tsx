import * as React from "react"
import { Button } from "@prismshadow/penguin-kit"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@prismshadow/penguin-kit"

import { appShortcuts } from "../blocks/demo-data"

const shortcuts = [
  { label: "Search sessions", keys: appShortcuts.searchSessions },
  { label: "New session", keys: appShortcuts.newSession },
  { label: "Resume", keys: appShortcuts.resume },
  { label: "Archive", keys: appShortcuts.archive },
]

export default function SheetNoCloseButton() {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="outline" />}>
        Shortcuts
      </SheetTrigger>
      <SheetContent showCloseButton={false}>
        <SheetHeader>
          <SheetTitle>Keyboard shortcuts</SheetTitle>
          <SheetDescription>
            Press Esc or click outside to close.
          </SheetDescription>
        </SheetHeader>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 px-4 text-sm">
          {shortcuts.map((s) => (
            <React.Fragment key={s.keys}>
              <dt>{s.label}</dt>
              <dd className="text-muted-foreground font-mono">{s.keys}</dd>
            </React.Fragment>
          ))}
        </dl>
      </SheetContent>
    </Sheet>
  )
}
