"use client"

import * as React from "react"
import { RotateCcwIcon } from "lucide-react"

import { Button, Suggestion, Suggestions } from "@prismshadow/penguin-kit"

const all = ["Rerun the suite", "Open a pull request", "Explain the backoff", "Show the CI log"]

export function MotionSuggestions() {
  const [left, setLeft] = React.useState(all)
  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <Suggestions className="flex-wrap" data-motion-target>
        {left.map((s) => (
          <Suggestion key={s} suggestion={s} onClick={() => setLeft((l) => l.filter((x) => x !== s))} />
        ))}
      </Suggestions>
      <Button variant="ghost" size="sm" className="w-fit" onClick={() => setLeft(all)} data-motion-action="reset">
        <RotateCcwIcon />
        Bring them back
      </Button>
    </div>
  )
}
