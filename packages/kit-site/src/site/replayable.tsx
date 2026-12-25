import type * as React from "react"

import { Button } from "@prismshadow/penguin-kit"

/** The place of a scripted turn, as high as it gets, with a button to play it again once it is over. */
export function Replayable({
  playing,
  onReplay,
  label,
  children,
}: {
  playing: boolean
  onReplay: () => void
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-72 w-full max-w-sm flex-col gap-4 py-6 text-sm">
      {children}
      {!playing && (
        <Button variant="outline" size="sm" shape="pill" className="mt-auto self-start" onClick={onReplay}>
          {label}
        </Button>
      )}
    </div>
  )
}
