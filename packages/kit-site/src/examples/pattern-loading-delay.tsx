"use client"

import * as React from "react"

import { Button, Skeleton } from "@prismshadow/penguin-kit"

/** True once `active` has lasted `delay` ms: a wait shorter than that shows nothing. */
function useDelayed(active: boolean, delay = 1000) {
  const [shown, setShown] = React.useState(false)
  React.useEffect(() => {
    if (!active) return setShown(false)
    const id = setTimeout(() => setShown(true), delay)
    return () => clearTimeout(id)
  }, [active, delay])
  return shown
}

const sessions = ["Fix flaky e2e in session list", "Migrate settings forms to Field", "Draft release notes for 0.3"]

export function PatternLoadingDelay() {
  const [loading, setLoading] = React.useState(false)
  const showSkeleton = useDelayed(loading)

  function load(ms: number) {
    setLoading(true)
    setTimeout(() => setLoading(false), ms)
  }

  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => load(500)} disabled={loading}>
          Load in 0.5 s
        </Button>
        <Button size="sm" variant="outline" onClick={() => load(2500)} disabled={loading}>
          Load in 2.5 s
        </Button>
      </div>
      {/* The list keeps its height while it loads, so nothing below it moves. */}
      <ul aria-busy={loading} className="rounded-xl border text-sm">
        {sessions.map((s) => (
          <li key={s} className="flex h-9 items-center border-b px-3 last:border-b-0">
            {loading && showSkeleton ? <Skeleton className="h-3 w-2/5" /> : loading ? null : s}
          </li>
        ))}
      </ul>
    </div>
  )
}
