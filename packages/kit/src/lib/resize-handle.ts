import * as React from "react"

interface ResizeHandleOptions {
  /** The handle. */
  ref: React.RefObject<HTMLElement | null>
  /** The element that carries the size, and `data-resizing` during a drag. */
  root: () => HTMLElement | null | undefined
  /** The custom property that holds the size there. */
  property: string
  /** Brings a size within the bounds, in whole px. */
  bound: (px: number) => number
  onValueChange: ((px: number) => void) | undefined
  onValueCommitted: ((px: number) => void) | undefined
}

/**
 * What the sidebar's handle and the dock's share. During a drag the handle writes the size and the
 * value it reports to the DOM and renders nothing; React hears of the size at the end.
 *
 * A drag ends with the button, and also when the pointer is lost: the size it reached is kept.
 */
export function useResizeHandle({
  ref,
  root,
  property,
  bound,
  onValueChange,
  onValueCommitted,
}: ResizeHandleOptions) {
  const [size, setSize] = React.useState<number | null>(null)

  const show = (px: number) => {
    root()?.style.setProperty(property, `${px}px`)
    ref.current?.setAttribute("aria-valuenow", String(px))
    onValueChange?.(px)
  }

  /** Takes a size at once, from a key or a double click. */
  const apply = (to: number) => {
    const px = bound(to)
    show(px)
    setSize(px)
    return px
  }

  /**
   * Starts a drag of the box, `start` px large now. `at` is the size that puts its edge at the
   * pointer.
   */
  const drag = (
    event: React.PointerEvent<HTMLElement>,
    start: number,
    at: (pointer: { clientX: number; clientY: number }) => number
  ) => {
    const box = root()
    if (!box) return
    event.preventDefault()
    const handle = event.currentTarget
    let last = start
    const move = (e: PointerEvent) => {
      const next = bound(at(e))
      if (next !== last) show((last = next))
    }
    const stop = () => {
      box.removeAttribute("data-resizing")
      handle.removeEventListener("pointermove", move)
      handle.removeEventListener("pointerup", stop)
      handle.removeEventListener("pointercancel", stop)
      handle.removeEventListener("lostpointercapture", stop)
      setSize(Math.round(last))
      if (last !== start) onValueCommitted?.(last)
    }
    handle.setPointerCapture(event.pointerId)
    box.setAttribute("data-resizing", "")
    handle.addEventListener("pointermove", move)
    handle.addEventListener("pointerup", stop)
    handle.addEventListener("pointercancel", stop)
    handle.addEventListener("lostpointercapture", stop)
  }

  return { size, setSize, apply, drag }
}
