import * as React from "react"
import { onContentSize } from "./observe-size"

// A ref for a dialog or alert that marks it with `data-scrolling` while its content itself scrolls (it
// has no DialogBody and is taller than its cap): then its header, footer and close button stay on
// screen while the rest scrolls between them. A pixel (rounding) does not count.
export function useBlockScroll() {
  return React.useCallback((popup: HTMLDivElement | null) => {
    if (!popup) return
    const stop = onContentSize(popup, () => {
      const isBox = !popup.hasAttribute("data-has-body") && /auto|scroll/.test(getComputedStyle(popup).overflowY)
      popup.toggleAttribute("data-scrolling", isBox && popup.scrollHeight > popup.clientHeight + 1)
    })
    return () => {
      stop()
      popup.removeAttribute("data-scrolling")
    }
  }, [])
}
