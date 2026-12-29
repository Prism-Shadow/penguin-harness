import * as React from "react"

import { onSize } from "./observe-size"

// A footer's row of buttons stands on one line or is a stack, never two and one: where a child
// wraps, the row gets `data-stacked`. The question is asked of the unstacked row, inside the
// observer's callback, so before anything is painted, and the answer can't swing.
export function useStackRow(ref: React.RefObject<HTMLElement | null>) {
  React.useEffect(() => {
    const row = ref.current
    if (!row) return
    const ask = () => {
      row.removeAttribute("data-stacked")
      const first = row.firstElementChild as HTMLElement | null
      const last = row.lastElementChild as HTMLElement | null
      if (first && last && last.offsetTop >= first.offsetTop + first.offsetHeight) row.setAttribute("data-stacked", "")
    }
    const stop = onSize([row], ask)
    // Stacked buttons are as wide as the row whatever they say: a shorter label changes no size.
    const words = new MutationObserver(ask)
    words.observe(row, { childList: true, characterData: true, subtree: true })
    return () => {
      stop()
      words.disconnect()
    }
  }, [ref])
}
