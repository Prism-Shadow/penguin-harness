"use client"

import * as React from "react"

/**
 * Whether scrollbars are drawn beside what they scroll (Windows, Linux, a Mac with a mouse) or laid
 * over it while it moves. A Mac changes its mind while the page is open, when a mouse is plugged in
 * or taken away, so one hidden box with a scrollbar is watched for the room that bar takes.
 */
const PROBE = 50

let drawn = false
let stop: (() => void) | null = null
const listeners = new Set<() => void>()

function watch(): () => void {
  if (typeof ResizeObserver === "undefined") return () => {}
  const box = document.createElement("div")
  box.setAttribute("aria-hidden", "true")
  box.style.cssText = `position:fixed;inset:0 auto auto -${PROBE}px;width:${PROBE}px;height:${PROBE}px;overflow-y:scroll;visibility:hidden;pointer-events:none;contain:strict`
  const inside = document.createElement("div")
  inside.style.height = "1px"
  box.append(inside)
  document.body.append(box)
  const observer = new ResizeObserver(([entry]) => {
    const next = entry !== undefined && entry.contentRect.width < PROBE
    if (next === drawn) return
    drawn = next
    listeners.forEach((listener) => listener())
  })
  observer.observe(inside)
  return () => {
    observer.disconnect()
    box.remove()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  stop ??= watch()
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    stop?.()
    stop = null
  }
}

export function useDrawnScrollbars(): boolean {
  return React.useSyncExternalStore(subscribe, () => drawn, () => false)
}
