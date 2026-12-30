import * as React from "react"
import { onSize } from "./observe-size"

// Plain comments, since the kit's declarations have a size limit and an app cannot import this.
interface Options {
  // The handle, and whether its edge is there to drag.
  ref: React.RefObject<HTMLElement | null>
  shown: boolean
  // The element around the handle that carries the size in `property`, and `data-resizing` during a
  // drag; and the one in it laid out at that size, also while the box itself is still opening.
  root: string
  // The parts of it that carry the size instead while it is dragged. The property is inherited, so
  // each move restyles all there is under an element that has it.
  moving?: string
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

// Holds the pointer for a drag from `handle` until it ends: `let go` with the button or as the
// pointer is lost, `undo` with Escape (the drag is to be taken back), `cut off` by the function it
// gives.
export function holdPointer(
  handle: HTMLElement,
  pointerId: number,
  move: (e: PointerEvent) => void,
  end: (how: "let go" | "undo" | "cut off") => void,
) {
  // A web page in a frame may run in a process of its own. Once the pointer is over it the page
  // hears it, whoever holds the capture, and the drag neither moves nor ends. So this sheet lies
  // over everything until the drag is over.
  const sheet = document.createElement("div")
  sheet.style.cssText = `position:fixed;inset:0;z-index:2147483647;cursor:${getComputedStyle(handle).cursor}`
  const ends = ["pointerup", "pointercancel", "lostpointercapture"] as const
  // A finger's moves are the drag's, and nothing else is made of them. Chrome otherwise coasts on from
  // a quick drag, also where nothing may scroll, and on Android, Windows and Linux it takes the next tap
  // for the one that stops the coast: the first button pressed after the drag did nothing.
  const keep = (e: TouchEvent) => {
    if (e.cancelable) e.preventDefault()
  }
  const finish = (how: Parameters<typeof end>[0]) => {
    sheet.remove()
    handle.removeEventListener("pointermove", move)
    handle.removeEventListener("touchmove", keep)
    for (const type of ends) handle.removeEventListener(type, stop)
    window.removeEventListener("keydown", escape, true)
    end(how)
  }
  const stop = () => finish("let go")
  // A web page that has the focus keeps the key: taking the focus for the drag would cost the page
  // its caret, for good.
  const escape = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return
    // The key is the drag's: it closes and stops nothing behind it.
    e.preventDefault()
    e.stopPropagation()
    finish("undo")
  }
  handle.setPointerCapture(pointerId)
  document.body.append(sheet)
  handle.addEventListener("pointermove", move)
  handle.addEventListener("touchmove", keep, { passive: false })
  for (const type of ends) handle.addEventListener(type, stop)
  window.addEventListener("keydown", escape, true)
  return () => finish("cut off")
}

// The size a key asks of a handle that has the focus, if it is one of the handle's keys.
export function sizeByKey(
  key: string,
  [grow, shrink]: readonly [string, string],
  size: number,
  { min, max, step }: { min: number; max: number; step: number }
): number | undefined {
  return { [grow]: size + step, [shrink]: size - step, Home: min, End: max }[key]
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
    return onSize([box], (entries) => keep((entries ? entries[0]!.contentRect : box.getBoundingClientRect())[axis]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, axis])

  const show = (px: number, on = [root()]) => {
    for (const el of on) el?.style.setProperty(property, `${px}px`)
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
    const moving = options.moving ? [...box.querySelectorAll<HTMLElement>(options.moving)] : [box]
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
    const before = {
      sizes: moving.map((el) => el.style.getPropertyValue(property)),
      value: handle.getAttribute("aria-valuenow"),
    }
    let last = start
    let next = start
    let frame = 0
    // One size a frame, the newest. The browser lays the page out to find what a pointer event is
    // over, so a second size in the frame would cost a layout, and a scroller at its end would be
    // pulled along to a size nobody sees.
    const write = () => {
      frame = 0
      if (next !== last) show((last = next), moving)
    }
    const move = (e: PointerEvent) => {
      next = bound(at(e) + grab)
      if (!frame) frame = requestAnimationFrame(write)
    }
    end.current = holdPointer(handle, event.pointerId, move, (how) => {
      cancelAnimationFrame(frame)
      if (how !== "undo") write()
      else if (last !== start) {
        change(Math.round(start))
        handle.setAttribute("aria-valuenow", before.value ?? String(Math.round(start)))
        last = start
      }
      end.current = null
      // At rest the box may have this size in other words (a dock's --dock-box). To its transition
      // that is another size: it would lay the page out for a third of a second and move nothing.
      // Escape, a box that closes and one let go where it was taken as it opened do move.
      const landed = how === "let go" && last !== start
      if (landed) box.style.transition = "none"
      box.removeAttribute("data-resizing")
      if (last !== start) box.style.setProperty(property, `${last}px`)
      if (last === start || options.moving)
        moving.forEach((el, i) => el.style.setProperty(property, before.sizes[i]!))
      if (last !== start) {
        setSize(last)
        change(last, true)
      }
      // React and the app have drawn that size by then. Reading a style takes it in.
      if (landed)
        queueMicrotask(() => {
          void getComputedStyle(box).transitionProperty
          box.style.transition = ""
        })
    })
    // From here the property is what is drawn, also where a box that is opening has got to.
    for (const el of moving) el.style.setProperty(property, `${start}px`)
    box.setAttribute("data-resizing", "")
  }

  return { size, apply, drag }
}
