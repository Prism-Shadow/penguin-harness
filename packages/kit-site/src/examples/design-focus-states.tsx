"use client"

import { Button, Input } from "@prismshadow/penguin-kit"

/** Both focus recipes drawn at rest, as they look under keyboard focus. */
export function DesignFocusStates() {
  return (
    <div className="grid w-full max-w-md gap-8 sm:grid-cols-2">
      <figure className="flex flex-col items-start gap-3">
        <Button variant="outline" tabIndex={-1} className="ring-ring ring-offset-background ring-2 ring-offset-2">
          Allow once
        </Button>
        <figcaption className="text-muted-foreground text-xs">A control: a 2px ring, 2px out</figcaption>
      </figure>
      <figure className="flex flex-col items-start gap-3">
        <Input
          aria-label="Branch"
          defaultValue="design/guidelines"
          tabIndex={-1}
          className="border-ring ring-ring/30 ring-offset-ring ring-3 ring-offset-1"
        />
        <figcaption className="text-muted-foreground text-xs">A text field: the border turns blue, with a soft halo</figcaption>
      </figure>
    </div>
  )
}
