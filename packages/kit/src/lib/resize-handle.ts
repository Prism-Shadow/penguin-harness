import * as React from "react"
import { hasNativeRO } from "./env"

// Plain comments, since the kit's declarations have a size limit and an app cannot import this.
interface Options {
  // The handle, and whether its edge is there to drag.
  ref: React.RefObject<HTMLElement | null>
  shown: boolean
  // The element around the handle that carries the size in `property`, and `data-resizing` during a
  // drag; and the one in it laid out at that size, also while the box itself is still opening.
  root: string
  property: string
  settled: string
  axis: "width" | "height"
  // Brings a size within the bounds, in whole px.
  bound: (px: number) => number
  // Hears every size of a drag, and at its end the one it reached with `done`.
  change: (px: number, done?: boolean) => void
}

// Whether `el` draws a scrollbar: it takes more than two borders do. An inline box has no inside.
const hasBar = (el: Element) =>
  el instanceof HTMLElement &&
  el.clientWidth > 0 &&
  Math.max(el.offsetWidth - el.clientWidth, el.offsetHeight - el.clientHeight) > 4

// Holds the pointer for a drag from `handle`, until the button comes up, the pointer is lost, or the
// function it gives is called. Escape ends it too, with `undo`: the drag is to be taken back.
export function holdPointer(
  handle: HTMLElement,
  pointerId: number,
  move: (e: PointerEvent) => void,
  end: (undo: boolean) => void,
) {
  // A web page in a frame may run in a process of its own. Once the pointer is over it the page
  // hears it, whoever holds the capture, and the drag neither moves nor ends. So this sheet lies
  // over everything until the drag is over.
  const sheet = document.createElement("div")
  sheet.style.cssText = `position:fixed;inset:0;z-index:2147483647;cursor:${getComputedStyle(handle).cursor}`
  const ends = ["pointerup", "pointercancel", "lostpointercapture"] as const
  const finish = (undo: boolean) => {
    sheet.remove()
    handle.removeEventListener("pointermove", move)
    for (const type of ends) handle.removeEventListener(type, stop)
    window.removeEventListener("keydown", escape, true)
    end(undo)
  }
  const stop = () => finish(false)
  // A web page that has the focus keeps the key: taking the focus for the drag would cost the page
  // its caret, for good.
  const escape = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return
    // The key is the drag's: it closes and stops nothing behind it.
    e.preventDefault()
    e.stopPropagation()
    finish(true)
  }
  handle.setPointerCapture(pointerId)
  document.body.append(sheet)
  handle.addEventListener("pointermove", move)
  for (const type of ends) handle.addEventListener(type, stop)
  window.addEventListener("keydown", escape, true)
  return stop
}

// What the sidebar's handle and the dock's share. During a drag the handle writes the size and the
// value it reports to the DOM and renders nothing; React hears of the size at the end.
//
// A drag ends with the button, and also when the pointer is lost or the edge goes (its box closed
// or folded): the size it reached is kept. Escape ends it at the size it started from.
export function useResizeHandle(options: Options) {
  const { ref, shown, property, axis, bound, change } = options
  const root = () => ref.current?.closest<HTMLElement>(options.root)
  // The size at rest, whoever set it (a drag, a key, the app); null until the box is laid out.
  const [size, setSize] = React.useState<number | null>(null)
  const end = React.useRef<(() => void) | null>(null)

  React.useLayoutEffect(() => () => end.current?.(), [shown])

  React.useLayoutEffect(() => {
    const box = shown ? root()?.querySelector(options.settled) : null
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
    change(px)
  }

  // Takes a size at once, from a key or a double click.
  const apply = (to: number) => {
    const px = bound(to)
    show(px)
    setSize(px)
    return px
  }

  // Starts a drag of the box, drawn `drawn` px large now. `at` is the size that would put its edge
  // at the pointer; the edge keeps its distance from it, so the first move is no jump.
  const drag = (event: React.PointerEvent, drawn: number, at: (e: PointerEvent) => number) => {
    const handle = ref.current
    const box = root()
    if (!handle || !box) return
    end.current?.()
    event.preventDefault()
    // The handle reaches over the scrollbar beside it. The browser gives it a point up to a px before
    // its box, while the bar, pressed on its own, ends at the whole px: up to there the press is the
    // bar's, which would scroll along with the drag.
    const { clientX: x, clientY: y } = event
    const reach = handle.getBoundingClientRect()
    if (x < Math.round(reach.left) || y < Math.round(reach.top)) {
      if (document.elementsFromPoint(x, y).some(hasBar)) return
    }
    // At rest a box may be drawn a pixel off its size (a part of a pixel, a margin around it).
    const start = size !== null && Math.abs(size - drawn) <= 1 ? size : drawn
    const grab = start - at(event.nativeEvent)
    const before = { size: box.style.getPropertyValue(property), value: handle.getAttribute("aria-valuenow") }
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
    end.current = holdPointer(handle, event.pointerId, move, (undo) => {
      cancelAnimationFrame(frame)
      if (!undo) write()
      else if (last !== start) {
        change(Math.round(start))
        handle.setAttribute("aria-valuenow", before.value ?? String(Math.round(start)))
        last = start
      }
      end.current = null
      box.removeAttribute("data-resizing")
      if (last === start) return void box.style.setProperty(property, before.size)
      setSize(last)
      change(last, true)
    })
    // From here the property is what is drawn, also where a box that is opening has got to.
    box.style.setProperty(property, `${start}px`)
    box.setAttribute("data-resizing", "")
  }

  return { size, apply, drag }
}
