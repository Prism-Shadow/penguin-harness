"use client"

import { ArrowDownIcon } from "lucide-react"
import * as React from "react"
import {
  MessageScroller as MessageScrollerPrimitive,
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility,
} from "@shadcn/react/message-scroller"
import { hasChildElement, incrementFlag } from "../lib/dom-flag"
import { useScrollFade } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { Button } from "./button"

function MessageScrollerProvider(
  props: React.ComponentProps<typeof MessageScrollerPrimitive.Provider>
) {
  return <MessageScrollerPrimitive.Provider {...props} />
}

function MessageScroller({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Root>) {
  return (
    <MessageScrollerPrimitive.Root
      data-slot="message-scroller"
      className={cn(
        "pk-message-scroller group/message-scroller relative flex size-full min-h-0 flex-col overflow-hidden",
        className
      )}
      {...props}
    />
  )
}

const STICKY_OPEN =
  '[data-sticky-head][aria-expanded="true"], [data-slot="trace-collapsible"][data-open] > [data-sticky-head]'

/**
 * Marks the sticky heads inside the scroller (an open Trace row's head, see `TraceCollapsible`)
 * with `data-stuck` while they are pinned at the top, so they can draw a hairline over what
 * scrolls under them. The sticking itself is CSS; this only reads positions, once per frame.
 */
function useStuckHeads<T extends HTMLElement>() {
  const ref = React.useRef<T | null>(null)
  React.useEffect(() => {
    const viewport = ref.current
    if (!viewport || typeof ResizeObserver === "undefined") return
    let frame = 0
    const update = () => {
      frame = 0
      const open = new Set(viewport.querySelectorAll<HTMLElement>(STICKY_OPEN))
      if (open.size === 0) {
        if (viewport.hasAttribute("data-has-stuck")) {
          for (const head of viewport.querySelectorAll<HTMLElement>("[data-stuck]")) {
            head.removeAttribute("data-stuck")
          }
          for (const head of viewport.querySelectorAll<HTMLElement>("[data-child-stuck]")) {
            head.removeAttribute("data-child-stuck")
          }
          viewport.removeAttribute("data-has-stuck")
        }
        return
      }
      // Phase 1: batched layout/style reads before any DOM mutations.
      const edge = viewport.getBoundingClientRect().top
      const scrollTop = viewport.scrollTop
      const states: Array<{ head: HTMLElement; stuck: boolean }> = []
      for (const head of open) {
        // A head is stuck from the moment it reaches its sticky line until it has fully left it:
        // pinned at its `top` offset, and also while the end of its own row pushes it up past
        // that line, so it keeps its fill over what slides under it. Fully above the line (an
        // inner head gone under its group's head, a head scrolled off) it is not.
        const style = getComputedStyle(head)
        const offset = style.position === "sticky" ? parseFloat(style.top) : NaN
        const rect = head.getBoundingClientRect()
        const stuck =
          scrollTop > 0 &&
          rect.top - edge <= offset + 0.5 &&
          rect.bottom - edge > offset + 0.5
        states.push({ head, stuck })
      }
      // Phase 2: batched DOM attribute writes.
      for (const head of viewport.querySelectorAll<HTMLElement>("[data-stuck]")) {
        if (!open.has(head)) head.removeAttribute("data-stuck")
      }
      for (const head of viewport.querySelectorAll<HTMLElement>("[data-child-stuck]")) {
        head.removeAttribute("data-child-stuck")
      }
      const stuckHeads: HTMLElement[] = []
      for (const { head, stuck } of states) {
        if (head.hasAttribute("data-stuck") !== stuck) head.toggleAttribute("data-stuck", stuck)
        if (stuck) stuckHeads.push(head)
      }
      if (viewport.hasAttribute("data-has-stuck") !== (stuckHeads.length > 0)) {
        viewport.toggleAttribute("data-has-stuck", stuckHeads.length > 0)
      }
      for (const head of stuckHeads) {
        let parentContent = head.parentElement?.closest<HTMLElement>(
          '[data-slot="trace-collapsible-content"]'
        )
        while (parentContent) {
          const outerCollapsible = parentContent.closest<HTMLElement>('[data-slot="trace-collapsible"]')
          const outerHead = outerCollapsible?.querySelector<HTMLElement>(
            ":scope > [data-sticky-head][data-stuck]"
          )
          if (outerHead) outerHead.setAttribute("data-child-stuck", "")
          parentContent = outerCollapsible?.parentElement?.closest<HTMLElement>(
            '[data-slot="trace-collapsible-content"]'
          )
        }
      }
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    viewport.addEventListener("scroll", schedule, { passive: true })
    const observer = new ResizeObserver(schedule)
    observer.observe(viewport)
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      viewport.removeEventListener("scroll", schedule)
      observer.disconnect()
    }
  }, [])
  return ref
}

/**
 * Keeps the scroller at its end when its box changes size (a narrower window, a dock opening) and
 * it was at the end before: the taller content would otherwise leave the latest message below the
 * fold. Only the viewport's own size is watched, so content growing while the person reads (a
 * streamed turn with `autoScroll` off) is not followed; a person who scrolled up is not moved; and
 * while a new turn is anchored at the top (the spacer shows) the primitive keeps that position.
 */
function useStayAtEnd<T extends HTMLElement>() {
  const ref = React.useRef<T | null>(null)
  React.useEffect(() => {
    const viewport = ref.current
    if (!viewport || typeof ResizeObserver === "undefined") return
    let atEnd = false
    let frame = 0
    const measure = () => {
      atEnd = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 1
    }
    const observer = new ResizeObserver(() => {
      if (!atEnd) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const spacer = viewport.querySelector<HTMLElement>("[data-message-scroller-spacer]")
        if (atEnd && (!spacer || spacer.hidden)) viewport.scrollTop = viewport.scrollHeight
      })
    })
    viewport.addEventListener("scroll", measure, { passive: true })
    observer.observe(viewport)
    frame = requestAnimationFrame(measure)
    return () => {
      cancelAnimationFrame(frame)
      viewport.removeEventListener("scroll", measure)
      observer.disconnect()
    }
  }, [])
  return ref
}

function MessageScrollerViewport({
  className,
  "aria-label": ariaLabel,
  ref,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Viewport>) {
  const t = useKitStrings()
  const stuckRef = useStuckHeads<HTMLDivElement>()
  const endRef = useStayAtEnd<HTMLDivElement>()
  const fadeRef = useScrollFade<HTMLDivElement>("y")
  const composedRef = useComposedRefs(ref, stuckRef, endRef, fadeRef)
  return (
    <MessageScrollerPrimitive.Viewport
      ref={composedRef}
      data-slot="message-scroller-viewport"
      aria-label={ariaLabel ?? t.messages}
      className={cn(
        "pk-message-scroller-viewport size-full min-h-0 min-w-0 scroll-fade-y scrollbar-thin scrollbar-gutter-stable overflow-y-auto overscroll-contain contain-content data-autoscrolling:scrollbar-thumb-transparent data-autoscrolling:scrollbar-track-transparent data-pending-scroll:invisible",
        className
      )}
      {...props}
    />
  )
}

/**
 * Whether the content has painted once. Items that mount after that are new messages and enter
 * (DESIGN.md §Motion); the ones present on load render settled.
 */
const PaintedContext = React.createContext<React.RefObject<boolean> | null>(null)

function MessageScrollerContent({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Content>) {
  const painted = React.useRef(false)
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      painted.current = true
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <PaintedContext.Provider value={painted}>
    <MessageScrollerPrimitive.Content
      data-slot="message-scroller-content"
      className={cn(
        "pk-message-scroller-content flex h-max min-h-full flex-col",
        className
      )}
      {...props}
    />
    </PaintedContext.Provider>
  )
}

function MessageScrollerItem({
  className,
  scrollAnchor = false,
  enter = true,
  ref,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Item> & {
  /**
   * Rise and fade in when added at the end after the conversation has painted (DESIGN.md
   * §Motion). Set `false` to bring your own entrance.
   */
  enter?: boolean
}) {
  const painted = React.useContext(PaintedContext)
  const local = React.useRef<HTMLDivElement | null>(null)
  const composedRef = useComposedRefs(ref, local)
  // Decided once, before the first paint: a row appended at the end of a painted conversation
  // enters; rows present on load, and history prepended above, do not. A new row also renders
  // in full on its first frames (`data-fresh`): under `content-visibility: auto` it would be laid
  // out at the 10rem placeholder first, and the scroller would anchor against that height and
  // then jump. Rows present on load render in full on their first frames too: the scroller sets
  // its default position (the end) before the browser has laid out any `content-visibility: auto`
  // row, so it would measure the placeholders, and at a narrow width the real heights would then
  // leave it short of the end. `contain-intrinsic-size: auto` keeps the rendered size afterwards.
  React.useLayoutEffect(() => {
    const el = local.current
    if (!el || !painted) return
    if (!painted.current) {
      el.setAttribute("data-fresh", "")
      let first = requestAnimationFrame(() => {
        first = requestAnimationFrame(() => el.removeAttribute("data-fresh"))
      })
      return () => cancelAnimationFrame(first)
    }
    // The content ends with the scroller's spacer; any item after this one means it was not
    // appended at the end.
    for (let next = el.nextElementSibling; next; next = next.nextElementSibling) {
      if (next.getAttribute("data-slot") === "message-scroller-item") return
    }
    el.setAttribute("data-fresh", "")
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (!el.hasAttribute("data-enter")) el.removeAttribute("data-fresh")
      })
    })
    if (!enter) return () => cancelAnimationFrame(frame)
    el.setAttribute("data-enter", "")
    const done = (event: AnimationEvent) => {
      if (event.animationName !== "pk-message-rise") return
      el.removeAttribute("data-enter")
      el.removeAttribute("data-fresh")
    }
    el.addEventListener("animationend", done)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener("animationend", done)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <MessageScrollerPrimitive.Item
      ref={composedRef}
      data-slot="message-scroller-item"
      scrollAnchor={scrollAnchor}
      className={cn(
        "pk-message-scroller-item min-w-0 shrink-0 [contain-intrinsic-size:auto_10rem] [content-visibility:auto] data-fresh:[content-visibility:visible]",
        className
      )}
      {...props}
    />
  )
}

/**
 * The scroller measures whether it is at the end after the page has laid out (and again as
 * content loads), so the button's first data-active flip happens with no action from the
 * person. Without this it would fade and slide in on page load (DESIGN.md §Motion: nothing
 * animates on load). The button stays transition-free until that first flip has painted, or
 * until the person interacts, whichever comes first.
 */
function useInitialActive() {
  const [on, setOn] = React.useState(true)
  const ref = React.useRef<HTMLElement | null>(null)
  React.useEffect(() => {
    if (!on) return
    let frame = 0
    const settle = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => requestAnimationFrame(() => setOn(false)))
    }
    const done = () => setOn(false)
    const el = ref.current
    const observer = new MutationObserver(settle)
    if (el) observer.observe(el, { attributes: true, attributeFilter: ["data-active"] })
    const events = ["wheel", "pointerdown", "keydown", "touchstart"] as const
    for (const e of events) window.addEventListener(e, done, { capture: true, passive: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      for (const e of events) window.removeEventListener(e, done, { capture: true })
    }
  }, [on])
  return { on, ref }
}

function MessageScrollerButton({
  direction = "end",
  className,
  children,
  render,
  variant = "secondary",
  size = "icon-sm",
  ref,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Button> &
  Pick<React.ComponentProps<typeof Button>, "variant" | "size">) {
  const t = useKitStrings()
  const initial = useInitialActive()
  const localRef = React.useRef<HTMLButtonElement | null>(null)
  const composedRef = useComposedRefs(ref, initial.ref, localRef)
  React.useLayoutEffect(() => {
    if (direction !== "end") return
    const el = localRef.current
    const scroller = el?.parentElement
    if (!el || scroller?.getAttribute("data-slot") !== "message-scroller") return
    let release: (() => void) | null = null
    const sync = () => {
      const active = el.getAttribute("data-active") === "true"
      if (active && !release) release = incrementFlag(scroller, "data-has-end-button")
      else if (!active && release) {
        release()
        release = null
      }
    }
    sync()
    const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(sync)
    observer?.observe(el, { attributes: true, attributeFilter: ["data-active"] })
    return () => {
      observer?.disconnect()
      release?.()
    }
  }, [direction])
  return (
    <MessageScrollerPrimitive.Button
      ref={composedRef}
      data-slot="message-scroller-button"
      data-initial={initial.on || undefined}
      data-direction={direction}
      data-variant={variant}
      data-size={size}
      direction={direction}
      className={cn(
        "pk-message-scroller-button absolute data-initial:transition-none transition-[translate,scale,opacity] duration-(--duration-enter) data-[active=false]:pointer-events-none data-[active=false]:scale-95 data-[active=false]:opacity-0 data-[active=false]:duration-(--duration-exit) data-[active=true]:translate-y-0 data-[active=true]:scale-100 data-[active=true]:opacity-100 data-[active=true]:ease-out data-[direction=end]:data-[active=false]:translate-y-full data-[direction=start]:top-4 data-[direction=start]:data-[active=false]:-translate-y-full data-[direction=start]:[&_svg]:rotate-180",
        className
      )}
      render={render ?? <Button variant={variant} size={size} />}
      {...props}
    >
      {children ?? (
        <>
          <ArrowDownIcon />
          <span className="sr-only">
            {direction === "end" ? t.scrollToEnd : t.scrollToStart}
          </span>
        </>
      )}
    </MessageScrollerPrimitive.Button>
  )
}

/**
 * The scroller's floating control on its own: the jump button's look (an opaque popover fill,
 * hairline and small shadow in both modes) and place (centred above the scroller's foot, which
 * is masked behind it while it shows), with no scroll behaviour. For a host that drives its own scrolling (a
 * `MessageScrollerFrame` transcript) and wires `onClick` itself; inside a `MessageScroller` use
 * `MessageScrollerButton`.
 */
function MessageScrollerFloatingButton({
  className,
  variant = "secondary",
  size = "icon-sm",
  ref,
  ...props
}: React.ComponentProps<typeof Button>) {
  const localRef = React.useRef<HTMLButtonElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  // Leaving (inert, while it fades out) it gives the foot back at once: the mask goes with the
  // press or the scroll that sent it away, not in a page already at rest.
  const leaving = !!props.inert
  React.useLayoutEffect(() => {
    const parent = localRef.current?.parentElement
    if (leaving || parent?.getAttribute("data-slot") !== "message-scroller") return
    return incrementFlag(parent, "data-has-end-button")
  }, [leaving])
  return (
    <Button
      ref={composedRef}
      data-slot="message-scroller-floating-button"
      variant={variant}
      size={size}
      className={cn("pk-message-scroller-button absolute", className)}
      {...props}
    />
  )
}

export {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
  MessageScrollerFloatingButton,
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility,
}

interface MessageScrollerFrameProps extends React.ComponentProps<"div"> {
  /** Classes for the inner message log. Native div props go to the viewport. */
  contentClassName?: string
  /** Jump controls, outline or selection UI placed outside the scroll box. */
  overlay?: React.ReactNode
}

/** A controlled transcript. The host owns follow and anchoring without a second scroll driver. */
function MessageScrollerFrame({
  children,
  className,
  contentClassName,
  overlay,
  "aria-label": label,
  ref,
  ...viewportProps
}: MessageScrollerFrameProps) {
  const t = useKitStrings()
  const stuckRef = useStuckHeads<HTMLDivElement>()
  const composedRef = useComposedRefs(ref, stuckRef)
  const hasFloatingButton = hasChildElement(
    overlay,
    (el) => el.type === MessageScrollerFloatingButton,
  )
  return (
    <div
      data-slot="message-scroller"
      data-has-end-button={hasFloatingButton ? "" : undefined}
      className="pk-message-scroller group/message-scroller relative flex size-full min-h-0 flex-col overflow-hidden"
    >
      <div
        ref={composedRef}
        data-slot="message-scroller-viewport"
        role="region"
        aria-label={label ?? t.messages}
        tabIndex={0}
        className={cn(
          "pk-message-scroller-viewport size-full min-h-0 min-w-0 scrollbar-thin scrollbar-gutter-stable overflow-y-auto overscroll-contain outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring",
          className
        )}
        {...viewportProps}
      >
        <div
          data-slot="message-scroller-content"
          role="log"
          aria-relevant="additions"
          className={cn("pk-message-scroller-content", contentClassName)}
        >
          {children}
        </div>
      </div>
      {overlay}
    </div>
  )
}

export { MessageScrollerFrame, type MessageScrollerFrameProps }
