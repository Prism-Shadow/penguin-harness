import * as React from "react"

// Rows that open. A row with nothing to open doesn't light up.
const ROW = ".pk-trace-collapsible-trigger:not([data-static])"

// How long the row under the pointer stands still before the list is taken to be at rest, in ms.
const REST = 60

const rowOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>(ROW) : null)

// Keeps `data-pointed` on the row of a MessageScroller that the pointer points at. The styles read
// it instead of `:hover` (the `pointed` variants, base.css): a row that slides under a pointer at
// rest matches `:hover` too, but nobody pointed at it. Each such row started its fade in and out,
// and a list on the move restyled some fifteen rows in every frame.
//
// A real move of the pointer, or a press, counts at once. A row that comes under the pointer in any
// other way counts when it has come to rest there. Nothing runs per frame: the row that slides past
// is only noted, and looked at a few times a second until it stays.
export function usePointedRow<T extends HTMLElement>() {
  const ref = React.useRef<T | null>(null)
  React.useEffect(() => {
    const view = ref.current
    if (!view) return
    let lit: HTMLElement | null = null
    const light = (row: HTMLElement | null) => {
      if (row === lit) return
      lit?.removeAttribute("data-pointed")
      row?.setAttribute("data-pointed", "")
      lit = row
    }

    let x = NaN
    let y = NaN
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || (event.clientX === x && event.clientY === y)) return
      x = event.clientX
      y = event.clientY
      light(rowOf(event.target))
    }
    const press = (event: PointerEvent) => {
      if (event.pointerType !== "touch") light(rowOf(event.target))
    }

    // What is under the pointer, and what was there, and how high, at the last look.
    let under: Element | null = null
    let seen: Element | null = null
    let place = NaN
    let timer = 0
    const look = () => {
      timer = 0
      if (!under?.isConnected) return light(null)
      const top = under.getBoundingClientRect().top
      if (under === seen && top === place) return light(rowOf(under))
      seen = under
      place = top
      timer = window.setTimeout(look, REST)
    }
    const over = (event: PointerEvent) => {
      if (event.pointerType === "touch") return
      under = event.target as Element
      // The list took the lit row away: it goes out where the pointer left it, and doesn't travel on.
      if (lit && !lit.contains(under)) light(null)
      if (timer) return
      seen = null
      timer = window.setTimeout(look, REST)
    }
    const leave = () => {
      under = null
      light(null)
    }

    view.addEventListener("pointermove", move, { passive: true })
    view.addEventListener("pointerdown", press, { passive: true })
    view.addEventListener("pointerover", over, { passive: true })
    view.addEventListener("pointerleave", leave, { passive: true })
    return () => {
      clearTimeout(timer)
      light(null)
      view.removeEventListener("pointermove", move)
      view.removeEventListener("pointerdown", press)
      view.removeEventListener("pointerover", over)
      view.removeEventListener("pointerleave", leave)
    }
  }, [])
  return ref
}
