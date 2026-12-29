import type * as React from "react"

/** How long a pointer rests before the first tooltip, and how long the next ones open at once. */
export const DELAY = 500
export const TIMEOUT = 400

interface Shown {
  // False while it fades out.
  open: boolean
  // Base UI's `data-instant`: true beside an open neighbour, "dismiss" for a close by a press or Escape.
  instant: boolean | "dismiss"
  anchor: HTMLElement
}

export interface TooltipRecord {
  disabled: boolean
  disableHoverablePopup: boolean
  /** Null while there is nothing on the page. */
  shown: Shown | null
  subscribe: (heard: () => void) => () => void
  show: (shown: Shown | null) => void
}

export function tooltipRecord(disabled: boolean, disableHoverablePopup: boolean): TooltipRecord {
  const listeners = new Set<() => void>()
  const record: TooltipRecord = {
    disabled,
    disableHoverablePopup,
    shown: null,
    subscribe(heard) {
      listeners.add(heard)
      return () => listeners.delete(heard)
    },
    show(shown) {
      record.shown = shown
      for (const heard of listeners) heard()
    },
  }
  return record
}

type Point = [x: number, y: number]
type Rect = Pick<DOMRect, "left" | "top" | "right" | "bottom">

const isIn = ([x, y]: Point, r: Rect, pad: number) =>
  x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad

function isInTriangle(p: Point, corners: Point[]) {
  const sides = corners.map(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % 3]!
    return (p[0] - bx) * (ay - by) - (ax - bx) * (p[1] - by)
  })
  return !(sides.some((side) => side < 0) && sides.some((side) => side > 0))
}

/** The edge of the popup that faces its trigger, for a pointer that left the trigger on that side. */
function edgeToward([x, y]: Point, from: DOMRect, to: DOMRect): Point[] | undefined {
  const [left, top, right, bottom] = [to.left - 4, to.top - 4, to.right + 4, to.bottom + 4]
  const [w, h] = [from.width * 0.65, from.height * 0.65]
  if (to.bottom <= from.top + 2) return y > from.top + h ? undefined : [[left, bottom], [right, bottom]]
  if (to.top >= from.bottom - 2) return y < from.bottom - h ? undefined : [[left, top], [right, top]]
  if (to.right <= from.left + 2) return x > from.left + w ? undefined : [[right, top], [right, bottom]]
  if (to.left >= from.right - 2) return x < from.right - w ? undefined : [[left, top], [left, bottom]]
}

export type TooltipManager = ReturnType<typeof tooltipManager>

/** Opens the tooltips of a group, one at a time. */
export function tooltipManager(config: () => { delay: number; closeDelay: number; timeout: number }) {
  let active: { record: TooltipRecord; anchor: HTMLElement; popup: HTMLElement | null; closeDelay?: number; open: boolean } | null = null
  let waiting: { record: TooltipRecord; timer: ReturnType<typeof setTimeout> } | null = null
  let closeTimer: ReturnType<typeof setTimeout> | undefined
  let stopTravel = () => {}
  let closedAt = -Infinity

  const stopWaiting = () => {
    clearTimeout(waiting?.timer)
    waiting = null
  }
  const stopClosing = () => {
    clearTimeout(closeTimer)
    stopTravel()
  }

  // The pointer leaving or focus moving away fades the tooltip out; a press or Escape closes it at once.
  const close = (dismiss = false) => {
    stopWaiting()
    stopClosing()
    if (!active?.open) return
    active.open = false
    closedAt = Date.now()
    active.record.show({ open: false, instant: dismiss && "dismiss", anchor: active.anchor })
  }
  const closeSoon = (closeDelay = active?.closeDelay ?? config().closeDelay) => {
    stopClosing()
    if (closeDelay > 0) closeTimer = setTimeout(close, closeDelay)
    else close()
  }

  const open = (record: TooltipRecord, anchor: HTMLElement, instant: boolean, closeDelay?: number) => {
    stopWaiting()
    // Never over what its own control has open: a menu or a popover says what the tooltip would.
    // A right-click menu marks its trigger with `data-popup-open` alone.
    if (record.disabled || !anchor.isConnected || anchor.matches('[aria-haspopup][aria-expanded="true"]')) return
    if (anchor.closest("[data-popup-open]")) return
    stopClosing()
    if (active && active.record !== record) active.record.show(null)
    active = { record, anchor, popup: active?.record === record ? active.popup : null, closeDelay, open: true }
    record.show({ open: true, instant, anchor })
  }

  /** The pointer is on its way to the popup: it stays while that goes on, and while the pointer rests on it. */
  const travel = (event: React.PointerEvent, closeDelay?: number) => {
    const { anchor, popup, record } = active!
    if (record.disableHoverablePopup || !popup) return false
    const from: Point = [event.clientX, event.clientY]
    const to = popup.getBoundingClientRect()
    const edge = to.width > 0 && edgeToward(from, anchor.getBoundingClientRect(), to)
    if (!edge) return false
    const end = () => closeSoon(closeDelay)
    let stall = setTimeout(end, 50)
    const move = ({ clientX, clientY }: PointerEvent) => {
      const at: Point = [clientX, clientY]
      clearTimeout(stall)
      // The popup lets the pointer through, so that a press lands on what lies under it.
      if (isIn(at, popup.getBoundingClientRect(), 2)) return
      if (isIn(at, anchor.getBoundingClientRect(), 1) || isInTriangle(at, [from, ...edge])) stall = setTimeout(end, 50)
      else end()
    }
    const own = new AbortController()
    document.addEventListener("pointermove", move, { passive: true, signal: own.signal })
    window.addEventListener("blur", end, { signal: own.signal })
    document.documentElement.addEventListener("pointerleave", end, { signal: own.signal })
    stopTravel = () => {
      clearTimeout(stall)
      own.abort()
    }
    return true
  }

  return {
    enter(record: TooltipRecord, el: HTMLElement, { delay, closeDelay, fromFocus }: { delay?: number; closeDelay?: number; fromFocus?: boolean } = {}) {
      if (record.disabled) return
      stopClosing()
      if (active?.open && active.record === record) {
        active.closeDelay = closeDelay
        if (active.anchor === el) return
        active.anchor = el
        return record.show({ open: true, instant: true, anchor: el })
      }
      stopWaiting()
      const given = config()
      const warm = !!active?.open || Date.now() - closedAt < given.timeout
      // Keyboard focus opens at once, as a pointer that comes from an open neighbour does.
      const wait = warm || fromFocus ? 0 : (delay ?? given.delay)
      if (wait > 0) waiting = { record, timer: setTimeout(() => open(record, el, false, closeDelay), wait) }
      else open(record, el, warm, closeDelay)
    },
    leave(record: TooltipRecord, { immediate, closeDelay, event }: { immediate?: boolean; closeDelay?: number; event?: React.PointerEvent } = {}) {
      if (waiting?.record === record) stopWaiting()
      if (!active?.open || active.record !== record) return
      stopClosing()
      if (immediate) close()
      else if (!event || !travel(event, closeDelay)) closeSoon(closeDelay)
    },
    setPopup(record: TooltipRecord, el: HTMLElement | null) {
      if (active?.record === record) active.popup = el
    },
    dismiss(record: TooltipRecord) {
      if (waiting?.record === record) stopWaiting()
      if (active?.record === record) close(true)
    },
    /** It has faded out. */
    gone(record: TooltipRecord) {
      if (!record.shown || record.shown.open) return
      if (active?.record === record) active = null
      record.show(null)
    },
    unmount(record: TooltipRecord) {
      if (waiting?.record === record) stopWaiting()
      if (active?.record !== record) return
      stopClosing()
      active = null
      record.show(null)
    },
  }
}

/** For a list outside any TooltipProvider. */
export const OUTSIDE = tooltipManager(() => ({ delay: DELAY, closeDelay: 0, timeout: TIMEOUT }))
