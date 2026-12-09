"use client"

import * as React from "react"

import { Button, Input, cn } from "@prismshadow/penguin-kit"

const controlFocus = cn("ring-ring ring-offset-background ring-2 ring-offset-2")
const fieldFocus = cn("border-ring ring-ring/30 ring-offset-ring ring-3 ring-offset-1")

/** A 3× view of a top-left corner (ring, gap and edge only), so the 2px gap and the halo can be told apart; decoration only. */
function Zoom({ children }: { children: React.ReactNode }) {
  return (
    <div aria-hidden inert className="bg-background relative h-16 w-28 overflow-hidden rounded-md border">
      <div className="absolute top-4 left-4 origin-top-left scale-300">{children}</div>
    </div>
  )
}

/** Both focus recipes drawn at rest, as they look under keyboard focus, each with its corner zoomed. */
export function DesignFocusStates() {
  return (
    <div className="grid w-full max-w-md gap-8 sm:grid-cols-2">
      <figure className="flex flex-col items-start gap-3">
        <Button variant="outline" tabIndex={-1} className={controlFocus}>
          Allow once
        </Button>
        <Zoom>
          {/* The same button with its label hidden: the loupe shows the edge, not half a glyph. */}
          <Button variant="outline" tabIndex={-1} className={controlFocus}>
            <span className="invisible">Allow once</span>
          </Button>
        </Zoom>
        <figcaption className="text-muted-foreground text-xs">Control</figcaption>
      </figure>
      <figure className="flex flex-col items-start gap-3">
        <Input aria-label="Branch" defaultValue="design/guidelines" tabIndex={-1} className={fieldFocus} />
        <Zoom>
          <Input tabIndex={-1} className={`w-40 ${fieldFocus}`} />
        </Zoom>
        <figcaption className="text-muted-foreground text-xs">Text field</figcaption>
      </figure>
    </div>
  )
}
