"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import { useRender } from "@base-ui/react/use-render"
import { closesWithPage, portalOfPage, useCloseWithPage } from "../lib/page-overlays"
import { isAtRest, isGivenFocus } from "../lib/pointing"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

const TooltipRoot = closesWithPage(TooltipPrimitive.Root)
const PagePortal = portalOfPage(TooltipPrimitive.Portal)

type TooltipContentProps = TooltipPrimitive.Popup.Props &
  Pick<
    TooltipPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding" | "collisionAvoidance" | "anchor"
  >

interface DelegatedTooltipRecord {
  disabled: boolean
  disableHoverablePopup: boolean
}

interface RecordSnapshot {
  mounted: boolean
  open: boolean
  // Skip the transition: `true` for a warm swap (a neighbour was open), "dismiss" for a close by a
  // press or Escape (Base UI's `data-instant` values).
  instant: boolean | "dismiss"
  anchor: HTMLElement | null
}

const CLOSED_SNAPSHOT: RecordSnapshot = {
  mounted: false,
  open: false,
  instant: false,
  anchor: null,
}

interface LeaveOpts {
  immediate?: boolean
  closeDelay?: number
  event?: React.PointerEvent
}

interface TooltipManager {
  enter: (
    record: DelegatedTooltipRecord,
    el: HTMLElement,
    opts?: { delay?: number; closeDelay?: number; fromFocus?: boolean }
  ) => void
  leave: (record: DelegatedTooltipRecord, opts?: LeaveOpts) => void
  setPopupEl: (record: DelegatedTooltipRecord, el: HTMLElement | null) => void
  dismiss: (record: DelegatedTooltipRecord) => void
  finishUnmount: (record: DelegatedTooltipRecord) => void
  unmount: (record: DelegatedTooltipRecord) => void
  isActive: (record: DelegatedTooltipRecord) => boolean
  subscribeRecord: (record: DelegatedTooltipRecord, fn: () => void) => () => void
  getRecordSnapshot: (record: DelegatedTooltipRecord) => RecordSnapshot
}

/** How long a pointer rests before the first tooltip, and how long the next ones open at once. */
const DELAY = 500
const TIMEOUT = 400

const TooltipManagerContext = React.createContext<TooltipManager | null>(null)
const DelegatedTooltipContext = React.createContext<DelegatedTooltipRecord | null>(null)

function isJsdom(): boolean {
  return typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)
}

function matchesFocusVisible(el: Element, hadPointerDown: boolean): boolean {
  if (isJsdom()) {
    if (hadPointerDown) return false
    if (typeof el.matches === "function" && el.matches !== Element.prototype.matches) {
      try {
        return el.matches(":focus-visible")
      } catch {
        return true
      }
    }
    return true
  }
  try {
    return el.matches(":focus-visible")
  } catch {
    return !hadPointerDown
  }
}

function pointInRect(x: number, y: number, r: DOMRect, pad = 0): boolean {
  return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad
}

function pointInTriangle(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): boolean {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by)
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy)
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay)
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0
  return !(hasNeg && hasPos)
}

function createTooltipManager(
  getConfig: () => { delay: number; closeDelay: number; timeout: number }
): TooltipManager {
  let activeRecord: DelegatedTooltipRecord | null = null
  let activeAnchor: HTMLElement | null = null
  let activePopup: HTMLElement | null = null
  let activeCloseDelay: number | undefined
  let activeOpen = false
  let pendingRecord: DelegatedTooltipRecord | null = null
  let openTimer: ReturnType<typeof setTimeout> | null = null
  let closeTimer: ReturnType<typeof setTimeout> | null = null
  let polygonCleanup: (() => void) | null = null
  let lastClosedAt = 0

  const snapshots = new Map<DelegatedTooltipRecord, RecordSnapshot>()
  const listeners = new Map<DelegatedTooltipRecord, Set<() => void>>()

  const emitRecord = (record: DelegatedTooltipRecord, next: RecordSnapshot) => {
    if (!next.mounted) snapshots.delete(record)
    else snapshots.set(record, next)
    const set = listeners.get(record)
    if (set) for (const fn of set) fn()
  }

  const clearOpen = () => {
    if (openTimer !== null) {
      clearTimeout(openTimer)
      openTimer = null
    }
    pendingRecord = null
  }
  const clearClose = () => {
    if (closeTimer !== null) {
      clearTimeout(closeTimer)
      closeTimer = null
    }
  }
  const clearPolygon = () => {
    polygonCleanup?.()
    polygonCleanup = null
  }

  // The pointer leaving or focus moving away fades the tooltip out; a press or Escape (`dismiss`)
  // closes it at once, as Base UI's own tooltip does.
  const closeActive = (dismiss?: boolean) => {
    clearOpen()
    clearClose()
    clearPolygon()
    const prev = activeRecord
    if (!prev || !activeOpen) return
    activeOpen = false
    lastClosedAt = Date.now()
    emitRecord(prev, { mounted: true, open: false, instant: !!dismiss && "dismiss", anchor: activeAnchor })
  }

  const scheduleClose = (record: DelegatedTooltipRecord, closeDelay?: number) => {
    clearClose()
    if (!activeOpen || activeRecord !== record) return
    const wait = closeDelay ?? activeCloseDelay ?? getConfig().closeDelay
    if (wait <= 0) {
      closeActive()
      return
    }
    closeTimer = setTimeout(() => {
      closeTimer = null
      if (activeRecord === record && activeOpen) closeActive()
    }, wait)
  }

  const showNow = (
    record: DelegatedTooltipRecord,
    el: HTMLElement,
    instant: boolean,
    closeDelay?: number
  ) => {
    // Never over what its own control has open: a menu or a popover says what the tooltip would.
    // A right-click menu marks its trigger with `data-popup-open` alone.
    if (record.disabled || !el.isConnected || el.matches('[aria-haspopup][aria-expanded="true"]')) return
    if (el.closest("[data-popup-open]")) return
    clearOpen()
    clearClose()
    clearPolygon()
    if (activeRecord && activeRecord !== record) {
      const prev = activeRecord
      activeOpen = false
      activeRecord = null
      activeAnchor = null
      activePopup = null
      activeCloseDelay = undefined
      emitRecord(prev, CLOSED_SNAPSHOT)
    }
    activeRecord = record
    activeAnchor = el
    activeCloseDelay = closeDelay
    activeOpen = true
    emitRecord(record, { mounted: true, open: true, instant, anchor: el })
  }

  const trackSafePolygon = (
    record: DelegatedTooltipRecord,
    leaveEvent: React.PointerEvent,
    closeDelay?: number
  ): boolean => {
    if (record.disableHoverablePopup || !activeAnchor || !activePopup) return false
    const tr = activeAnchor.getBoundingClientRect()
    const pr = activePopup.getBoundingClientRect()
    if ((tr.width === 0 && tr.height === 0) || (pr.width === 0 && pr.height === 0)) return false

    const lx = leaveEvent.clientX
    const ly = leaveEvent.clientY
    // Determine which side the popup sits on relative to the trigger, and whether the pointer
    // exited toward the popup (eligible for safe-polygon travel) rather than away from it.
    let c1x = 0
    let c1y = 0
    let c2x = 0
    let c2y = 0
    const pad = 4
    if (pr.bottom <= tr.top + 2) {
      if (ly > tr.top + tr.height * 0.65) return false
      c1x = pr.left - pad
      c1y = pr.bottom + pad
      c2x = pr.right + pad
      c2y = pr.bottom + pad
    } else if (pr.top >= tr.bottom - 2) {
      if (ly < tr.bottom - tr.height * 0.65) return false
      c1x = pr.left - pad
      c1y = pr.top - pad
      c2x = pr.right + pad
      c2y = pr.top - pad
    } else if (pr.right <= tr.left + 2) {
      if (lx > tr.left + tr.width * 0.65) return false
      c1x = pr.right + pad
      c1y = pr.top - pad
      c2x = pr.right + pad
      c2y = pr.bottom + pad
    } else if (pr.left >= tr.right - 2) {
      if (lx < tr.right - tr.width * 0.65) return false
      c1x = pr.left - pad
      c1y = pr.top - pad
      c2x = pr.left - pad
      c2y = pr.bottom + pad
    } else {
      return false
    }

    clearPolygon()
    let stallTimer: ReturnType<typeof setTimeout> | null = null
    const stopAndClose = () => {
      clearPolygon()
      scheduleClose(record, closeDelay)
    }
    const armStall = () => {
      if (stallTimer !== null) clearTimeout(stallTimer)
      stallTimer = setTimeout(stopAndClose, 50)
    }
    const onMove = (e: PointerEvent) => {
      if (activeRecord !== record || !activeOpen || !activePopup || !activeAnchor) {
        clearPolygon()
        return
      }
      const x = e.clientX
      const y = e.clientY
      const curPr = activePopup.getBoundingClientRect()
      const curTr = activeAnchor.getBoundingClientRect()
      // Resting on the tooltip keeps it, so that its text can be read there. The popup itself lets the
      // pointer through: a press lands on what lies under it, and closes it.
      if (pointInRect(x, y, curPr, 2)) {
        if (stallTimer !== null) clearTimeout(stallTimer)
        stallTimer = null
        return
      }
      if (pointInRect(x, y, curTr, 1) || pointInTriangle(x, y, lx, ly, c1x, c1y, c2x, c2y)) {
        armStall()
        return
      }
      stopAndClose()
    }
    const onLeaveWindow = () => stopAndClose()
    document.addEventListener("pointermove", onMove, { passive: true })
    window.addEventListener("blur", onLeaveWindow)
    document.documentElement.addEventListener("pointerleave", onLeaveWindow)
    armStall()
    polygonCleanup = () => {
      if (stallTimer !== null) clearTimeout(stallTimer)
      document.removeEventListener("pointermove", onMove)
      window.removeEventListener("blur", onLeaveWindow)
      document.documentElement.removeEventListener("pointerleave", onLeaveWindow)
    }
    return true
  }

  return {
    enter(record, el, opts) {
      if (record.disabled) return
      clearClose()
      clearPolygon()
      if (activeOpen && activeRecord === record) {
        activeCloseDelay = opts?.closeDelay
        if (activeAnchor !== el) {
          activeAnchor = el
          emitRecord(record, { mounted: true, open: true, instant: true, anchor: el })
        }
        return
      }
      clearOpen()
      const { delay: providerDelay, timeout } = getConfig()
      const warm = activeOpen || (lastClosedAt > 0 && Date.now() - lastClosedAt < timeout)
      // Keyboard focus opens at once; moving it on from an open tooltip swaps with no animation,
      // as the pointer does in the delay group.
      const wait = warm || opts?.fromFocus ? 0 : (opts?.delay ?? providerDelay)
      if (wait <= 0) {
        showNow(record, el, warm, opts?.closeDelay)
        return
      }
      pendingRecord = record
      openTimer = setTimeout(() => {
        openTimer = null
        if (pendingRecord === record) {
          pendingRecord = null
          showNow(record, el, false, opts?.closeDelay)
        }
      }, wait)
    },
    leave(record, opts) {
      if (pendingRecord === record) clearOpen()
      if (!activeOpen || activeRecord !== record) return
      clearClose()
      if (opts?.immediate) {
        closeActive()
        return
      }
      if (opts?.event && trackSafePolygon(record, opts.event, opts.closeDelay)) {
        return
      }
      scheduleClose(record, opts?.closeDelay)
    },
    setPopupEl(record, el) {
      if (activeRecord === record) activePopup = el
    },
    dismiss(record) {
      if (pendingRecord === record) clearOpen()
      if (activeRecord === record) closeActive(true)
    },
    finishUnmount(record) {
      const snap = snapshots.get(record)
      if (!snap || snap.open) return
      if (activeRecord === record) {
        activeRecord = null
        activeAnchor = null
        activePopup = null
        activeCloseDelay = undefined
      }
      emitRecord(record, CLOSED_SNAPSHOT)
    },
    unmount(record) {
      if (pendingRecord === record) clearOpen()
      if (activeRecord === record) {
        clearClose()
        clearPolygon()
        activeOpen = false
        activeRecord = null
        activeAnchor = null
        activePopup = null
        activeCloseDelay = undefined
        emitRecord(record, CLOSED_SNAPSHOT)
      }
      snapshots.delete(record)
    },
    isActive(record) {
      return activeOpen && activeRecord === record
    },
    subscribeRecord(record, fn) {
      let set = listeners.get(record)
      if (!set) {
        set = new Set()
        listeners.set(record, set)
      }
      set.add(fn)
      return () => {
        set.delete(fn)
        if (set.size === 0) {
          listeners.delete(record)
          if (pendingRecord === record) clearOpen()
          if (activeRecord === record && !activeOpen) {
            clearClose()
            clearPolygon()
          }
        }
      }
    },
    getRecordSnapshot(record) {
      return snapshots.get(record) ?? CLOSED_SNAPSHOT
    },
  }
}

/**
 * The first tooltip in a group waits `delay` ms (500 by default, DESIGN.md §Motion) so that a
 * pointer passing over a row of icons does not fire one per icon; once one is open, its
 * neighbours open at once and without animation.
 */
function TooltipProvider({
  delay = DELAY,
  closeDelay = 0,
  timeout = TIMEOUT,
  children,
  ...props
}: TooltipPrimitive.Provider.Props) {
  const configRef = React.useRef({ delay, closeDelay, timeout })
  configRef.current = { delay, closeDelay, timeout }
  const managerRef = React.useRef<TooltipManager | null>(null)
  if (managerRef.current === null) {
    managerRef.current = createTooltipManager(() => configRef.current)
  }
  const manager = managerRef.current
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delay={delay}
      closeDelay={closeDelay}
      timeout={timeout}
      {...props}
    >
      <TooltipManagerContext.Provider value={manager}>
        {children}
      </TooltipManagerContext.Provider>
    </TooltipPrimitive.Provider>
  )
}

function DelegatedTooltip({
  disabled = false,
  disableHoverablePopup = false,
  children,
  manager,
}: {
  disabled?: boolean
  disableHoverablePopup?: boolean
  children?: React.ReactNode
  manager: TooltipManager
}) {
  const recordRef = React.useRef<DelegatedTooltipRecord | null>(null)
  if (recordRef.current === null) {
    recordRef.current = { disabled, disableHoverablePopup }
  }
  const record = recordRef.current
  React.useLayoutEffect(() => {
    record.disabled = disabled
    record.disableHoverablePopup = disableHoverablePopup
    if (disabled && manager.isActive(record)) manager.leave(record, { immediate: true })
  }, [disabled, disableHoverablePopup, manager, record])
  React.useEffect(() => () => manager.unmount(record), [manager, record])
  return <DelegatedTooltipContext.Provider value={record}>{children}</DelegatedTooltipContext.Provider>
}

/**
 * A tooltip opens for a person who points: with the pointer, or by moving the focus. It does not open
 * over what slid under a pointer at rest, nor on the focus an opening dialog takes. Nor does it on
 * focus handed back by a closing menu or dialog: it would repeat what the trigger just did, and take
 * the next Escape (the one meant for the sheet or dialog around it) for itself.
 */
function Tooltip({ onOpenChange, ...props }: TooltipPrimitive.Root.Props) {
  const manager = React.useContext(TooltipManagerContext)
  const canDelegate =
    manager !== null &&
    props.open === undefined &&
    props.defaultOpen === undefined &&
    onOpenChange === undefined &&
    props.onOpenChangeComplete === undefined &&
    props.handle === undefined &&
    props.actionsRef === undefined &&
    props.trackCursorAxis === undefined &&
    typeof props.children !== "function"

  if (canDelegate) {
    return (
      <DelegatedTooltip
        disabled={props.disabled}
        disableHoverablePopup={props.disableHoverablePopup}
        manager={manager}
      >
        {props.children as React.ReactNode}
      </DelegatedTooltip>
    )
  }

  return (
    <DelegatedTooltipContext.Provider value={null}>
      <TooltipRoot
        data-slot="tooltip"
        onOpenChange={(open, details) => {
          if (open && details.reason === "trigger-focus" && isGivenFocus(details.event)) {
            details.cancel()
            return
          }
          onOpenChange?.(open, details)
        }}
        {...props}
      />
    </DelegatedTooltipContext.Provider>
  )
}

function DelegatedTooltipTrigger({
  record,
  manager,
  ref,
  render,
  delay,
  closeDelay,
  closeOnClick = true,
  disabled: triggerDisabled,
  handle: _handle,
  payload: _payload,
  ...rest
}: TooltipPrimitive.Trigger.Props & {
  record: DelegatedTooltipRecord
  manager: TooltipManager
}) {
  const pointerDownRef = React.useRef(false)
  // The element the pointer is known to be over.
  const overRef = React.useRef<HTMLElement | null>(null)
  const effectiveDisabled = triggerDisabled ?? record.disabled
  const enter = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch" || isAtRest(event)) return
    overRef.current = event.currentTarget
    if (!effectiveDisabled) manager.enter(record, event.currentTarget, { delay, closeDelay })
  }
  return useRender({
    defaultTagName: "button",
    ref: ref as React.Ref<HTMLElement> | undefined,
    render: render as useRender.RenderProp<Record<string, unknown>> | undefined,
    props: mergeProps<"button">(
      {
        "data-slot": "tooltip-trigger",
        onPointerEnter: enter,
        // What came under a pointer at rest is pointed at with the next move. And a trigger that took
        // the place of the element under the pointer may never hear that the pointer came: the browser
        // names the element that is gone as the one it came from, and React waits for that one to be
        // left. The next move tells it.
        onPointerMove: (event) => {
          if (overRef.current !== event.currentTarget) enter(event)
        },
        onPointerLeave: (event) => {
          pointerDownRef.current = false
          overRef.current = null
          manager.leave(record, { closeDelay, event })
        },
        onPointerDown: (event) => {
          pointerDownRef.current = true
          overRef.current = event.currentTarget
          if (closeOnClick) manager.dismiss(record)
        },
        onFocus: (event) => {
          if (effectiveDisabled) return
          const hadPointer = pointerDownRef.current
          if (isGivenFocus(event.nativeEvent)) return
          if (!matchesFocusVisible(event.currentTarget, hadPointer)) return
          manager.enter(record, event.currentTarget, { closeDelay, fromFocus: true })
        },
        onBlur: () => {
          pointerDownRef.current = false
          manager.leave(record, { immediate: true })
        },
      } as React.ComponentProps<"button">,
      rest as React.ComponentProps<"button">
    ),
  })
}

function TooltipTrigger({ ...props }: TooltipPrimitive.Trigger.Props) {
  const record = React.useContext(DelegatedTooltipContext)
  const manager = React.useContext(TooltipManagerContext)
  if (record !== null && manager !== null) {
    return <DelegatedTooltipTrigger record={record} manager={manager} {...props} />
  }
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

/** A list outside any TooltipProvider has its tooltip all the same, as a Tooltip there does. */
let ownManager: TooltipManager | undefined
const managerOutside = () =>
  (ownManager ??= createTooltipManager(() => ({ delay: DELAY, closeDelay: 0, timeout: TIMEOUT })))

/**
 * One tooltip for a whole list of controls, where one each would cost every row its own: spread
 * `area` on the list and render `tooltip` inside it. `controlOf` finds the control under the
 * pointer or the focus and `label` what to say of it, null for nothing; both are asked as the
 * pointer comes to a control. A control that is another tooltip's trigger is left to that one.
 */
function useTooltipArea(
  controlOf: (target: Element) => HTMLElement | null,
  label: (control: HTMLElement) => string | null | undefined
) {
  const manager = React.useContext(TooltipManagerContext) ?? managerOutside()
  const [record] = React.useState<DelegatedTooltipRecord>(() => ({ disabled: false, disableHoverablePopup: true }))
  const at = React.useRef<HTMLElement | null>(null)
  const pressed = React.useRef(false)
  // A control came under the pointer while that was at rest: the next move points at it.
  const waits = React.useRef(false)
  React.useEffect(() => () => manager.unmount(record), [manager, record])
  const leave = (immediate?: boolean) => {
    at.current = null
    manager.leave(record, { immediate })
  }
  const enter = (event: React.SyntheticEvent<HTMLElement>, fromFocus?: boolean) => {
    // What opened from a control (a popover's own list) is in the React tree, not in this list.
    if (!event.currentTarget.contains(event.target as Node)) return
    const control = controlOf(event.target as Element)
    if (control === at.current && !fromFocus) return
    leave()
    at.current = control
    if (!control || control.dataset.slot === "tooltip-trigger" || !label(control)) return
    manager.enter(record, control, { fromFocus })
  }
  return {
    area: {
      // The app-wide hint for clipped text (TooltipHints) leaves this list alone.
      "data-tooltip-owned": "",
      onPointerOver: (event: React.PointerEvent<HTMLElement>) => {
        if (event.pointerType === "touch") return
        waits.current = isAtRest(event) && controlOf(event.target as Element) !== at.current
        if (waits.current) leave()
        else enter(event)
      },
      onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
        if (!waits.current || isAtRest(event)) return
        waits.current = false
        enter(event)
      },
      onPointerLeave: () => {
        pressed.current = waits.current = false
        leave()
      },
      onPointerDown: () => {
        pressed.current = true
        manager.dismiss(record)
      },
      onFocus: (event: React.FocusEvent<HTMLElement>) => {
        if (isGivenFocus(event.nativeEvent) || !matchesFocusVisible(event.target, pressed.current)) return
        enter(event, true)
      },
      onBlur: () => {
        pressed.current = false
        leave(true)
      },
    },
    tooltip: <TooltipAreaContent record={record} manager={manager} label={label} />,
  }
}

function TooltipAreaContent({
  record,
  manager,
  label,
}: {
  record: DelegatedTooltipRecord
  manager: TooltipManager
  label: (control: HTMLElement) => string | null | undefined
}) {
  const snap = React.useSyncExternalStore(
    React.useCallback((fn: () => void) => manager.subscribeRecord(record, fn), [manager, record]),
    () => manager.getRecordSnapshot(record)
  )
  const text = React.useMemo(() => snap.anchor && label(snap.anchor), [snap.anchor, label])
  if (!snap.mounted) return null
  return (
    <ActiveDelegatedTooltipContent
      record={record}
      manager={manager}
      snap={snap}
      contentProps={{ className: "whitespace-pre-line wrap-anywhere", children: text }}
    />
  )
}

function ActiveDelegatedTooltipContent({
  record,
  manager,
  snap,
  contentProps,
}: {
  record: DelegatedTooltipRecord
  manager: TooltipManager
  snap: RecordSnapshot
  contentProps: TooltipContentProps
}) {
  // Start closed and open in useLayoutEffect on cold open so Base UI plays `data-starting-style`;
  // warm delay-group switches start open immediately (no re-animation).
  const [shownOpen, setShownOpen] = React.useState(snap.instant ? snap.open : false)
  React.useLayoutEffect(() => {
    setShownOpen(snap.open && !contentProps.hidden)
  }, [snap.open, contentProps.hidden])

  const anchor = React.useMemo(
    () => (snap.anchor ? heldAnchor(snap.anchor) : undefined),
    [snap.anchor]
  )
  const { ref: contentRef } = contentProps

  const setPopupRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      manager.setPopupEl(record, node)
    },
    [manager, record]
  )
  const composedRef = useComposedRefs(setPopupRef, contentRef as React.Ref<HTMLDivElement> | undefined)
  useCloseWithPage(
    () => shownOpen,
    () => manager.dismiss(record)
  )

  return (
    <TooltipPrimitive.Root
      open={shownOpen}
      onOpenChange={(next) => {
        if (!next) manager.dismiss(record)
      }}
      onOpenChangeComplete={(next) => {
        if (!next) manager.finishUnmount(record)
      }}
    >
      {tooltipPortal(contentProps, anchor, {
        ref: composedRef,
        "data-instant": snap.instant === true ? "delay" : snap.instant || undefined,
      })}
    </TooltipPrimitive.Root>
  )
}

/**
 * The portal, positioner and popup (with its arrow) both tooltip paths render. `fallbackAnchor`
 * applies when the caller gave none; `over` replaces popup props (the delegated path's ref).
 * The popup never takes the pointer: what it lies over can be pressed through it.
 */
function tooltipPortal(
  {
    className,
    side = "top",
    sideOffset = 4,
    align = "center",
    alignOffset = 0,
    collisionPadding,
    collisionAvoidance,
    anchor,
    children,
    ...rest
  }: TooltipContentProps,
  fallbackAnchor?: TooltipContentProps["anchor"],
  over?: Partial<TooltipPrimitive.Popup.Props> & { "data-instant"?: string }
) {
  return (
    <PagePortal>
      <TooltipPrimitive.Positioner
        anchor={anchor ?? fallbackAnchor}
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        collisionAvoidance={collisionAvoidance}
        // Whatever width a note is given, it is never wider than the room it has: on a phone the
        // widest would run past the edge.
        className="pointer-events-none isolate z-50 max-w-(--available-width)"
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            "pk-tooltip-content z-50 w-fit max-w-xs origin-(--transform-origin) bg-foreground text-background",
            className
          )}
          {...rest}
          {...over}
        >
          {children}
          {/* ui-allow hand-forced: Base UI writes the arrow's top on the element */}
          <TooltipPrimitive.Arrow className="pk-tooltip-arrow pk-tooltip-arrow-logical z-50 bg-foreground fill-foreground data-[side=bottom]:top-1 data-[side=left]:top-1/2! data-[side=left]:-right-1 data-[side=left]:-translate-y-1/2 data-[side=right]:top-1/2! data-[side=right]:-left-1 data-[side=right]:-translate-y-1/2 data-[side=top]:-bottom-2.5" />
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </PagePortal>
  )
}

function DelegatedTooltipContent({
  record,
  manager,
  contentProps,
}: {
  record: DelegatedTooltipRecord
  manager: TooltipManager
  contentProps: TooltipContentProps
}) {
  const subscribe = React.useCallback(
    (fn: () => void) => manager.subscribeRecord(record, fn),
    [manager, record]
  )
  const getSnapshot = React.useCallback(
    () => manager.getRecordSnapshot(record),
    [manager, record]
  )
  const snap = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  if (!snap.mounted || (contentProps.hidden && !snap.open)) return null
  return (
    <ActiveDelegatedTooltipContent
      record={record}
      manager={manager}
      snap={snap}
      contentProps={contentProps}
    />
  )
}

function TooltipContent(allProps: TooltipContentProps) {
  const record = React.useContext(DelegatedTooltipContext)
  const manager = React.useContext(TooltipManagerContext)
  if (record !== null && manager !== null) {
    return <DelegatedTooltipContent record={record} manager={manager} contentProps={allProps} />
  }
  return tooltipPortal(allProps)
}

/**
 * A word or a mark that says more: `hint` shows under the pointer, and on focus, which it takes
 * itself, so the keyboard reaches it too. A picture says `mark`: the hint, a sentence then, is also
 * its name. `dotted` draws the line that promises an explanation, for a word in running text.
 */
function Hinted({
  hint,
  mark = false,
  dotted = false,
  side,
  className,
  ...props
}: React.ComponentProps<"span"> & {
  dotted?: boolean
  side?: TooltipContentProps["side"]
} & ({ hint: string; mark: true } | { hint: React.ReactNode; mark?: false })) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            data-slot="hinted"
            {...(mark && { role: "img", "aria-label": hint as string })}
            className={cn("pk-hinted", mark && "pk-hinted-mark", dotted && "pk-hinted-dotted", className)}
            {...props}
          />
        }
      />
      <TooltipContent side={side} className="wrap-anywhere">
        {hint}
      </TooltipContent>
    </Tooltip>
  )
}

export { Hinted, Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, useTooltipArea }

interface TooltipHint {
  anchor: Element
  label: string
  side?: TooltipPrimitive.Positioner.Props["side"]
  code?: boolean
}

/**
 * The hint's anchor: the element's box while it is in the document, its last box once a re-render
 * has removed it, so a hint fading out stays where it was instead of jumping to the page corner.
 */
function heldAnchor(el: Element) {
  let last = el.getBoundingClientRect()
  return {
    contextElement: el,
    getBoundingClientRect: () => (el.isConnected ? (last = el.getBoundingClientRect()) : last),
  }
}

/**
 * A single delayed hint for clipped labels and content generated outside React. Ordinary
 * TooltipTrigger elements own their own popup. Measuring after the delay avoids layout work
 * for every line the pointer crosses.
 */
function TooltipHints({ resolve, delay = 500 }: {
  resolve: (target: Element) => TooltipHint | null
  delay?: number
}) {
  const [hint, setHint] = React.useState<TooltipHint | null>(null)
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let target: Element | null = null
    // Only observe DOM removals while a target is actively hovered/focused so idle updates
    // (streaming, route switches, overlays) incur zero body-wide MutationObserver callbacks.
    const detached = new MutationObserver(() => {
      if (target && !target.isConnected) close()
    })
    const close = () => {
      clearTimeout(timer)
      if (target !== null) {
        target = null
        detached.disconnect()
      }
      setHint(null)
    }
    const show = (event: PointerEvent | FocusEvent) => {
      const el = event.target
      if (!(el instanceof Element) || el === target) return
      close()
      if ("pointerType" in event) {
        if (event.pointerType === "touch") return
        // The next move points at what came under a pointer at rest.
        if (isAtRest(event)) return document.addEventListener("pointermove", show, { once: true })
      } else if (isGivenFocus(event)) return
      if (el.closest('[data-slot="tooltip-trigger"],[data-slot="tooltip-content"],[title],[data-tooltip-owned]')) return
      target = el
      detached.observe(document.body, { childList: true, subtree: true })
      timer = setTimeout(() => {
        if (el.isConnected) setHint(resolve(el))
      }, delay)
    }
    const leave = (event: PointerEvent) => {
      if (event.relatedTarget instanceof Node && target?.contains(event.relatedTarget)) return
      close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close()
    }
    document.addEventListener("pointerover", show)
    document.addEventListener("pointerout", leave)
    document.addEventListener("pointerdown", close, true)
    document.addEventListener("focusin", show)
    document.addEventListener("focusout", close)
    window.addEventListener("keydown", escape, true)
    window.addEventListener("resize", close)
    window.addEventListener("scroll", close, true)
    return () => {
      clearTimeout(timer)
      detached.disconnect()
      document.removeEventListener("pointerover", show)
      document.removeEventListener("pointermove", show)
      document.removeEventListener("pointerout", leave)
      document.removeEventListener("pointerdown", close, true)
      document.removeEventListener("focusin", show)
      document.removeEventListener("focusout", close)
      window.removeEventListener("keydown", escape, true)
      window.removeEventListener("resize", close)
      window.removeEventListener("scroll", close, true)
    }
  }, [resolve, delay])
  // The root stays mounted, so the hint opens and closes on the tooltip's own fade; the last hint
  // is held while it fades out.
  const [shown, setShown] = React.useState<TooltipHint | null>(null)
  if (hint && hint !== shown) setShown(hint)
  const anchor = React.useMemo(() => shown && heldAnchor(shown.anchor), [shown])
  return (
    <Tooltip open={hint !== null} onOpenChangeComplete={(open) => !open && !hint && setShown(null)}>
      {shown && anchor && (
        <TooltipContent
          anchor={anchor}
          side={shown.side ?? "bottom"}
          className={cn("pointer-events-none whitespace-pre-wrap wrap-anywhere", shown.code && "font-mono")}
        >
          {shown.label}
        </TooltipContent>
      )}
    </Tooltip>
  )
}

export { TooltipHints, type TooltipHint }
