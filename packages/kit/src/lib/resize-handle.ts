import * as React from "react"
import { hasNativeRO } from "./env"

interface ResizeHandleOptions {
  /** The handle. */
  ref: React.RefObject<HTMLElement | null>
  /** Whether the edge is there to drag. */
  shown: boolean
  /** The element that carries the size, and `data-resizing` during a drag. */
  root: () => HTMLElement | null | undefined
  /** The custom property that holds the size there. */
  property: string
  /** An element laid out at the size, also while the box itself is still opening. */
  settled: () => Element | null | undefined
  axis: "width" | "height"
  /** Brings a size within the bounds, in whole px. */
  bound: (px: number) => number
  onValueChange: ((px: number) => void) | undefined
  onValueCommitted: ((px: number) => void) | undefined
}

/**
 * What the sidebar's handle and the dock's share. During a drag the handle writes the size and the
 * value it reports to the DOM and renders nothing; React hears of the size at the end.
 *
 * A drag ends with the button, and also when the pointer is lost or the edge goes (its box closed
 * or folded): the size it reached is kept.
 */
export function useResizeHandle({
  ref,
  shown,
  root,
  property,
  settled,
  axis,
  bound,
  onValueChange,
  onValueCommitted,
}: ResizeHandleOptions) {
  // The size at rest, whoever set it (a drag, a key, the app); null until the box is laid out.
  const [size, setSize] = React.useState<number | null>(null)
  const end = React.useRef<(() => void) | null>(null)

  React.useLayoutEffect(() => () => end.current?.(), [shown])

  React.useLayoutEffect(() => {
    const box = shown ? settled() : null
    if (!box) return
    const keep = (px: number) => {
      // A hidden box measures nothing, and in a drag the handle reports for itself.
      if (px >= 1 && !end.current) setSize(Math.round(px))
    }
    if (!hasNativeRO()) return keep(box.getBoundingClientRect()[axis])
    const observer = new ResizeObserver(([entry]) => keep(entry!.contentRect[axis]))
    observer.observe(box)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, axis])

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
   * Starts a drag of the box, drawn `drawn` px large now. `at` is the size that would put its edge
   * at the pointer; the edge keeps its distance from it, so the first move is no jump.
   */
  const drag = (
    event: React.PointerEvent<HTMLElement>,
    drawn: number,
    at: (pointer: { clientX: number; clientY: number }) => number
  ) => {
    const box = root()
    if (!box) return
    end.current?.()
    event.preventDefault()
    const handle = event.currentTarget
    // At rest a box may be drawn a pixel off its size (a part of a pixel, a margin around it).
    const start = size !== null && Math.abs(size - drawn) <= 1 ? size : drawn
    const grab = start - at(event)
    let last = start
    let next = start
    let frame = 0
    // One size a frame, the newest. The browser lays the page out to find what a pointer event is
    // over, so a second size in the frame would cost a layout, and a scroller at its end would be
    // pulled along to a size nobody sees.
    const write = () => {
      frame = 0
      if (next !== last) show((last = next))
    }
    const move = (e: PointerEvent) => {
      next = bound(at(e) + grab)
      if (!frame) frame = requestAnimationFrame(write)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      write()
      end.current = null
      box.removeAttribute("data-resizing")
      handle.removeEventListener("pointermove", move)
      handle.removeEventListener("pointerup", stop)
      handle.removeEventListener("pointercancel", stop)
      handle.removeEventListener("lostpointercapture", stop)
      if (last === start) return
      setSize(last)
      onValueCommitted?.(last)
    }
    end.current = stop
    handle.setPointerCapture(event.pointerId)
    box.setAttribute("data-resizing", "")
    handle.addEventListener("pointermove", move)
    handle.addEventListener("pointerup", stop)
    handle.addEventListener("pointercancel", stop)
    handle.addEventListener("lostpointercapture", stop)
  }

  return { size, apply, drag }
}
