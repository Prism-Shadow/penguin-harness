"use client"

import * as React from "react"

import { Badge, Button, Popover, PopoverContent, PopoverTrigger } from "@prismshadow/penguin-kit"

// Got it closes the tip for good; Escape or a click outside only closes it for now. A real app keeps
// this per person (here it lasts until the page reloads).
const seen = new Set<string>()

export function PatternOnboardingTip() {
  const [isNew, setIsNew] = React.useState(!seen.has("plan-mode"))
  const [open, setOpen] = React.useState(!seen.has("plan-mode"))

  function dismiss() {
    seen.add("plan-mode")
    setOpen(false)
    setIsNew(false)
  }

  return (
    <div className="flex min-h-40 flex-col items-center justify-end gap-3">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={<Button variant="outline" size="sm" className="rounded-full" />}>
          Plan mode
          {isNew ? <Badge variant="info">New</Badge> : null}
        </PopoverTrigger>
        <PopoverContent side="top" className="w-64 text-sm">
          <p>In plan mode the agent proposes a plan before it edits files.</p>
          <div className="mt-3 flex items-center justify-between gap-2">
            <a href="/docs" className="underline underline-offset-4">
              Learn more
            </a>
            <Button size="sm" onClick={dismiss}>
              Got it
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {!open && !isNew ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            seen.delete("plan-mode")
            setIsNew(true)
            setOpen(true)
          }}
        >
          Reset the example
        </Button>
      ) : null}
    </div>
  )
}
