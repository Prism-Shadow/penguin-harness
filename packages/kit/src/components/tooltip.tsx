"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import { useRender } from "@base-ui/react/use-render"
import { closesWithPage, portalOfPage, useCloseWithPage } from "../lib/page-overlays"
import { isAtRest, isGivenFocus } from "../lib/pointing"
import { useComposedRefs } from "../lib/text"
import { DELAY, OUTSIDE, TIMEOUT, tooltipManager, tooltipRecord, type TooltipManager, type TooltipRecord } from "../lib/tooltip-manager"
import { cn } from "../lib/utils"

const TooltipRoot = closesWithPage(TooltipPrimitive.Root)
const PagePortal = portalOfPage(TooltipPrimitive.Portal)

type TooltipContentProps = TooltipPrimitive.Popup.Props &
  Pick<
    TooltipPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding" | "collisionAvoidance" | "anchor"
  >

const TooltipManagerContext = React.createContext<TooltipManager | null>(null)
/** A tooltip that the provider's one manager opens: only the open one costs a popup. */
const TooltipRecordContext = React.createContext<{ record: TooltipRecord; manager: TooltipManager } | null>(null)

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
  const config = React.useRef({ delay, closeDelay, timeout })
  config.current = { delay, closeDelay, timeout }
  const [manager] = React.useState(() => tooltipManager(() => config.current))
  return (
    <TooltipPrimitive.Provider data-slot="tooltip-provider" delay={delay} closeDelay={closeDelay} timeout={timeout} {...props}>
      <TooltipManagerContext.Provider value={manager}>{children}</TooltipManagerContext.Provider>
    </TooltipPrimitive.Provider>
  )
}

function ManagedTooltip({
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
  const [record] = React.useState(() => tooltipRecord(disabled, disableHoverablePopup))
  React.useLayoutEffect(() => {
    Object.assign(record, { disabled, disableHoverablePopup })
    if (disabled) manager.leave(record, { immediate: true })
  }, [disabled, disableHoverablePopup, manager, record])
  React.useEffect(() => () => manager.unmount(record), [manager, record])
  const value = React.useMemo(() => ({ record, manager }), [record, manager])
  return <TooltipRecordContext.Provider value={value}>{children}</TooltipRecordContext.Provider>
}

/** What only a root of its own can do. */
const OF_A_ROOT = ["open", "defaultOpen", "onOpenChange", "onOpenChangeComplete", "handle", "actionsRef", "trackCursorAxis"] as const

/**
 * A tooltip opens for a person who points: with the pointer, or by moving the focus. It does not open
 * over what slid under a pointer at rest, nor on the focus an opening dialog takes. Nor does it on
 * focus handed back by a closing menu or dialog: it would repeat what the trigger just did, and take
 * the next Escape (the one meant for the sheet or dialog around it) for itself.
 */
function Tooltip({ onOpenChange, ...props }: TooltipPrimitive.Root.Props) {
  const manager = React.useContext(TooltipManagerContext)
  const { children } = props
  if (manager && !onOpenChange && typeof children !== "function" && OF_A_ROOT.every((name) => (props as Record<string, unknown>)[name] === undefined))
    return (
      <ManagedTooltip disabled={props.disabled} disableHoverablePopup={props.disableHoverablePopup} manager={manager}>
        {children}
      </ManagedTooltip>
    )
  return (
    <TooltipRecordContext.Provider value={null}>
      <TooltipRoot
        data-slot="tooltip"
        onOpenChange={(open, details) => {
          if (open && details.reason === "trigger-focus" && isGivenFocus(details.event)) details.cancel()
          else onOpenChange?.(open, details)
        }}
        {...props}
      />
    </TooltipRecordContext.Provider>
  )
}

function ManagedTrigger({
  record,
  manager,
  ref,
  render,
  delay,
  closeDelay,
  closeOnClick = true,
  disabled = record.disabled,
  handle: _handle,
  payload: _payload,
  ...rest
}: TooltipPrimitive.Trigger.Props & { record: TooltipRecord; manager: TooltipManager }) {
  // The element the pointer is known to be over.
  const over = React.useRef<HTMLElement | null>(null)
  const enter = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch" || isAtRest(event)) return
    over.current = event.currentTarget
    if (!disabled) manager.enter(record, event.currentTarget, { delay, closeDelay })
  }
  return useRender({
    defaultTagName: "button",
    ref: ref as React.Ref<HTMLElement> | undefined,
    render: render as useRender.RenderProp<Record<string, unknown>> | undefined,
    props: mergeProps<"button">(
      {
        "data-slot": "tooltip-trigger",
        onPointerEnter: enter,
        // What came under a pointer at rest is pointed at with the next move. And a trigger that took the
        // place of the element under the pointer may never hear that the pointer came: the browser names
        // the element that is gone as the one it came from, and React waits for that one to be left.
        onPointerMove: (event) => {
          if (over.current !== event.currentTarget) enter(event)
        },
        onPointerLeave: (event) => {
          over.current = null
          manager.leave(record, { closeDelay, event })
        },
        onPointerDown: (event) => {
          over.current = event.currentTarget
          if (closeOnClick) manager.dismiss(record)
        },
        onFocus: (event) => {
          if (disabled || isGivenFocus(event.nativeEvent) || !event.currentTarget.matches(":focus-visible")) return
          manager.enter(record, event.currentTarget, { closeDelay, fromFocus: true })
        },
        onBlur: () => manager.leave(record, { immediate: true }),
      } as React.ComponentProps<"button">,
      rest as React.ComponentProps<"button">
    ),
  })
}

function TooltipTrigger({ ...props }: TooltipPrimitive.Trigger.Props) {
  const managed = React.useContext(TooltipRecordContext)
  if (managed) return <ManagedTrigger {...managed} {...props} />
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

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
  const manager = React.useContext(TooltipManagerContext) ?? OUTSIDE
  const [record] = React.useState(() => tooltipRecord(false, true))
  const at = React.useRef<HTMLElement | null>(null)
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
        waits.current = false
        leave()
      },
      onPointerDown: () => manager.dismiss(record),
      onFocus: (event: React.FocusEvent<HTMLElement>) => {
        if (!isGivenFocus(event.nativeEvent) && event.target.matches(":focus-visible")) enter(event, true)
      },
      onBlur: () => leave(true),
    },
    tooltip: <ManagedContent record={record} manager={manager} label={label} className="whitespace-pre-line wrap-anywhere" />,
  }
}

type ManagedContentProps = TooltipContentProps & {
  record: TooltipRecord
  manager: TooltipManager
  /** What the tooltip says of the control it stands at, in place of `children`. */
  label?: (control: HTMLElement) => string | null | undefined
}

function ManagedContent(props: ManagedContentProps) {
  const { record } = props
  const shown = React.useSyncExternalStore(record.subscribe, () => record.shown, () => record.shown)
  return shown && (shown.open || !props.hidden) ? <OpenContent {...props} shown={shown} /> : null
}

function OpenContent({
  record,
  manager,
  label,
  shown,
  ref,
  ...props
}: ManagedContentProps & { shown: NonNullable<TooltipRecord["shown"]> }) {
  // Opened in an effect, so that Base UI plays the opening; what follows an open neighbour is there at once.
  const [open, setOpen] = React.useState(shown.instant ? shown.open : false)
  React.useLayoutEffect(() => setOpen(shown.open && !props.hidden), [shown.open, props.hidden])
  const anchor = React.useMemo(() => heldAnchor(shown.anchor), [shown.anchor])
  const text = React.useMemo(() => label?.(shown.anchor), [shown.anchor, label])
  const popup = React.useCallback((el: HTMLElement | null) => manager.setPopup(record, el), [manager, record])
  const composedRef = useComposedRefs<HTMLDivElement>(popup, ref)
  const dismiss = () => manager.dismiss(record)
  useCloseWithPage(() => open, dismiss)
  return (
    <TooltipPrimitive.Root
      open={open}
      onOpenChange={(next) => !next && dismiss()}
      onOpenChangeComplete={(next) => !next && manager.gone(record)}
    >
      {tooltipPortal(label ? { ...props, children: text } : props, anchor, {
        ref: composedRef,
        "data-instant": shown.instant === true ? "delay" : shown.instant || undefined,
      })}
    </TooltipPrimitive.Root>
  )
}

/**
 * What a tooltip draws. `fallbackAnchor` applies when the caller gave none; `over` replaces popup
 * props. The popup never takes the pointer: what it lies over can be pressed through it.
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
        className="pointer-events-none isolate z-60 max-w-(--available-width)"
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

function TooltipContent(props: TooltipContentProps) {
  const managed = React.useContext(TooltipRecordContext)
  return managed ? <ManagedContent {...props} {...managed} /> : tooltipPortal(props)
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
function TooltipHints({ resolve, delay = DELAY }: {
  resolve: (target: Element) => TooltipHint | null
  delay?: number
}) {
  const [hint, setHint] = React.useState<TooltipHint | null>(null)
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let target: Element | null = null
    // Only while something is pointed at: a reply that streams would call it for every word.
    const detached = new MutationObserver(() => {
      if (target && !target.isConnected) close()
    })
    const close = () => {
      clearTimeout(timer)
      target = null
      detached.disconnect()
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
    const own = new AbortController()
    const { signal } = own
    document.addEventListener("pointerover", show, { signal })
    document.addEventListener("pointerout", leave, { signal })
    document.addEventListener("pointerdown", close, { signal, capture: true })
    document.addEventListener("focusin", show, { signal })
    document.addEventListener("focusout", close, { signal })
    window.addEventListener("keydown", escape, { signal, capture: true })
    window.addEventListener("resize", close, { signal })
    window.addEventListener("scroll", close, { signal, capture: true })
    return () => {
      own.abort()
      clearTimeout(timer)
      detached.disconnect()
      document.removeEventListener("pointermove", show)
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

export { Hinted, Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, useTooltipArea, TooltipHints, type TooltipHint }
