"use client"

import * as React from "react"
import { useRender } from "@base-ui/react/use-render"
import { mergeProps } from "@base-ui/react/merge-props"
import { useControllableState } from "../lib/controlled"
import { useSwapAnimation } from "../lib/presence"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

type ClampedTextContextValue = {
  lines: number
  expanded: boolean
  setExpanded: (next: boolean) => void
  overflowing: boolean
  setOverflowing: (next: boolean) => void
  contentId: string
}

const ClampedTextContext = React.createContext<ClampedTextContextValue | null>(null)

function useClampedText() {
  const ctx = React.useContext(ClampedTextContext)
  if (!ctx) throw new Error("ClampedText parts must be used inside <ClampedText>")
  return ctx
}

/**
 * Long text cut after a few lines, with "Show more" to read the rest. The toggle shows only when
 * the text is longer than `lines`, and it is measured again as the width changes.
 */
function ClampedText({
  lines = 3,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
  style,
  ...props
}: React.ComponentProps<"div"> & {
  /** How many lines show while collapsed. */
  lines?: number
  /** Whether the whole text shows. */
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [expanded, setExpandedState] = useControllableState(openProp, defaultOpen)
  const [overflowing, setOverflowing] = React.useState(false)
  const contentId = React.useId()
  const setExpanded = React.useCallback(
    (next: boolean) => {
      setExpandedState(next)
      onOpenChange?.(next)
    },
    [setExpandedState, onOpenChange]
  )
  return (
    <ClampedTextContext.Provider value={{ lines, expanded, setExpanded, overflowing, setOverflowing, contentId }}>
      <div
        data-slot="clamped-text"
        data-open={expanded ? "" : undefined}
        className={cn("pk-clamped-text flex flex-col items-start", className)}
        style={{ "--clamped-text-lines": lines, ...style } as React.CSSProperties}
        {...props}
      />
    </ClampedTextContext.Provider>
  )
}

/** The text. It accepts the props of a `<div>`; render it as a `<p>` with `render={<p />}`. */
function ClampedTextContent({
  className,
  render,
  children,
  ...props
}: useRender.ComponentProps<"div">) {
  const { expanded, setOverflowing, contentId } = useClampedText()
  const ref = React.useRef<HTMLElement>(null)
  const measure = React.useCallback(() => {
    const el = ref.current
    if (!el) return
    // Collapsed with no inline height tween: read directly without dirtying inline styles.
    if (!expanded && !el.style.height) {
      setOverflowing(el.scrollHeight > el.clientHeight + 1)
      return
    }
    // Measure as it would be collapsed, so the toggle stays once the text is open. An
    // `!important` height outranks the Show more / less height tween, which would otherwise
    // be measured in its place and hide the toggle mid-tween.
    const height = el.style.getPropertyValue("height")
    const priority = el.style.getPropertyPriority("height")
    el.style.setProperty("height", "auto", "important")
    if (expanded) el.dataset.measuring = ""
    setOverflowing(el.scrollHeight > el.clientHeight + 1)
    delete el.dataset.measuring
    el.style.setProperty("height", height, priority)
  }, [expanded, setOverflowing])
  // A new text is measured before it is painted, so the toggle comes with it: the observer's answer
  // is drawn a frame later, and the row it adds pushes down what stands below. Not on Show more /
  // less, which changes no answer: measured then, an open text shrinks for a moment, and a scroller
  // resting at its end loses its place.
  const latest = React.useRef(measure)
  latest.current = measure
  React.useLayoutEffect(() => latest.current(), [children])
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure])
  // Show more / less: the text eases to its new height instead of jumping.
  useSwapAnimation(ref, expanded, { height: true, fade: false })
  return useRender({
    defaultTagName: "div",
    render,
    ref,
    props: mergeProps<"div">(
      {
        id: contentId,
        "data-slot": "clamped-text-content",
        // Stretched to the column (the root aligns its children to the start, which would
        // size the text to its longest line and push the page sideways).
        className: cn("pk-clamped-text-content min-w-0 self-stretch wrap-break-word", className),
        children,
      } as React.ComponentProps<"div">,
      props
    ),
  })
}

/**
 * Shows or hides the rest. It renders nothing while the text fits. Without children it reads
 * "Show more" and "Show less".
 */
function ClampedTextTrigger({ className, children, onClick, ...props }: React.ComponentProps<"button">) {
  const t = useKitStrings()
  const { expanded, setExpanded, overflowing, contentId } = useClampedText()
  if (!overflowing) return null
  return (
    <button
      type="button"
      data-slot="clamped-text-trigger"
      aria-expanded={expanded}
      aria-controls={contentId}
      className={cn("pk-clamped-text-trigger", className)}
      onClick={(event) => {
        onClick?.(event)
        if (!event.defaultPrevented) setExpanded(!expanded)
      }}
      {...props}
    >
      {children ?? (expanded ? t.collapseText : t.expandText)}
    </button>
  )
}

export { ClampedText, ClampedTextContent, ClampedTextTrigger }
