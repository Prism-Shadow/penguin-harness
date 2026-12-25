"use client"

import * as React from "react"
import { SearchIcon } from "lucide-react"
import { Button, Card, CardContent, FindBar, FindBarControls, FindBarInput, Typography, useFind } from "@prismshadow/penguin-kit"

export function FindBarClose() {
  const content = React.useRef<HTMLDivElement>(null)
  const opener = React.useRef<HTMLButtonElement>(null)
  const [open, setOpen] = React.useState(false)
  const find = useFind(content, { open })

  return (
    <div
      className="flex w-full max-w-md flex-col gap-3"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === "f") {
          event.preventDefault()
          setOpen(true)
        }
      }}
    >
      {open ? (
        <FindBar {...find} aria-label="Find in the notes" onClose={() => setOpen(false)} finalFocus={opener}>
          <FindBarInput autoFocus />
          <FindBarControls />
        </FindBar>
      ) : (
        <Button ref={opener} variant="outline" size="sm" className="self-end" onClick={() => setOpen(true)}>
          <SearchIcon />
          Find
        </Button>
      )}
      <Card tabIndex={0} role="region" aria-label="Notes">
        <CardContent>
          <Typography ref={content} size="sm">
            <p>
              The agent host keeps one process per machine. It restarts on its own after a crash and
              reports the crash in the session that was running.
            </p>
            <p>To restart the host by hand, stop it from the machine’s menu and start it again.</p>
          </Typography>
        </CardContent>
      </Card>
    </div>
  )
}
