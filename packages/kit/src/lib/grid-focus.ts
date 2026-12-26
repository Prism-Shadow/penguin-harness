import type { KeyboardEvent } from "react"

/** The item `key` leads to from `from`, by the items' laid-out places; `from` itself for none. */
function destination(items: readonly HTMLElement[], from: HTMLElement, key: string): HTMLElement | undefined {
  const at = items.indexOf(from)
  const here = from.getBoundingClientRect()
  switch (key) {
    case "Home":
      return items[0]
    case "End":
      return items.at(-1)
    case "ArrowLeft":
    case "ArrowRight": {
      const onward = (key === "ArrowRight") === (getComputedStyle(from).direction !== "rtl")
      return items[at + (onward ? 1 : -1)]
    }
    case "ArrowDown":
    case "ArrowUp": {
      // The nearest row that way, and in it the item closest to this one's column.
      let best: HTMLElement | undefined
      let least = Infinity
      for (const item of items) {
        const box = item.getBoundingClientRect()
        const gap = key === "ArrowDown" ? box.top - here.bottom : here.top - box.bottom
        const away = gap * 1000 + Math.abs(box.left - here.left)
        if (item === from || gap < -1 || away >= least) continue
        best = item
        least = away
      }
      return best
    }
  }
}

/**
 * The arrow keys, Home and End among `items` laid out in rows: moves the focus from the item that
 * has it to the one the key leads to, and says whether it did. Left and right follow the order the
 * items are given in, across rows; up and down go to the nearest row. An inert item is passed over.
 * At an edge, with a modifier held, or with the focus on no item, the key is left as it was.
 */
export function moveFocusInGrid(event: KeyboardEvent, items: Iterable<HTMLElement>): boolean {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false
  const all = [...items].filter((item) => item.closest("[inert]") === null)
  const from = all.find((item) => item === event.target)
  const to = from && destination(all, from, event.key)
  if (!to || to === from) return false
  event.preventDefault()
  to.focus()
  return true
}
