"use client"

import * as React from "react"
import { Radio as RadioPrimitive } from "@base-ui/react/radio"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"
import { cva, type VariantProps } from "class-variance-authority"
import { useFollowed } from "../lib/controlled"
import { useIndicator } from "../lib/indicator"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

const segmentedVariants = cva(
  "pk-segmented group/segmented",
  {
    variants: {
      size: {
        default: "pk-segmented-size-default",
        sm: "pk-segmented-size-sm",
        lg: "pk-segmented-size-lg",
      },
    },
    defaultVariants: { size: "default" },
  }
)

const SegmentedContext = React.createContext<{ size: "default" | "sm" | "lg" }>({ size: "default" })

/**
 * Wraps the options into even rows (`data-wrap`, `--cols`) while one row is too narrow for their
 * whole labels, and puts them back on one row once it is not. Each measure starts from that one
 * row, so the answer never depends on what stood there before; it runs when the control or an option
 * resizes (a font arriving) or its labels change, before that frame paints, and writes nothing where
 * one row fits.
 */
function useWrap(root: React.RefObject<HTMLElement | null>) {
  const measured = React.useRef<string | null>(null)
  const fit = React.useCallback(() => {
    const el = root.current
    if (!el) return
    el.removeAttribute("data-wrap")
    const room = el.clientWidth
    const items = [...el.querySelectorAll<HTMLElement>("[data-slot=segmented-item]")]
    const { columnGap, paddingLeft } = getComputedStyle(el)
    const gap = parseFloat(columnGap) || 0
    const inset = parseFloat(paddingLeft) || 0
    // By the options, not by scrollWidth: the raised chip still has its place and width of before,
    // and a control that wrapped once would never stand on one line again.
    // The 2px are the rounding to whole pixels: the options' places go up by it, the well's width down.
    if (Math.max(...items.map((item) => item.offsetLeft + item.offsetWidth)) + inset <= room + 2) return
    const widest = Math.max(...items.map((item) => item.getBoundingClientRect().width)) + gap
    const most = Math.max(1, Math.floor((room - 2 * inset + gap) / widest))
    el.style.setProperty("--cols", `${Math.ceil(items.length / Math.ceil(items.length / most))}`)
    el.setAttribute("data-wrap", "")
  }, [root])
  React.useLayoutEffect(() => {
    const labels = root.current?.textContent ?? null
    if (labels === measured.current) return
    measured.current = labels
    fit()
  })
  React.useLayoutEffect(() => {
    if (!root.current || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(fit)
    ro.observe(root.current)
    for (const item of root.current.querySelectorAll("[data-slot=segmented-item]")) ro.observe(item)
    return () => ro.disconnect()
  }, [root, fit])
}

/**
 * A 2- to 5-way choice drawn as one control: the options sit in a well and the chosen one is a
 * raised chip that slides to the option chosen, by a click or the arrow keys. Exactly one option is on. Built on Base UI's RadioGroup: the group is one tab stop
 * that rests on the chosen option, and the arrow keys choose the next one. Options share the width
 * evenly while it allows, and a label is never broken or cut: beside a label the control moves
 * under it once both do not fit, and where one row is still too narrow it wraps between options.
 */
function Segmented(given: Omit<RadioGroupPrimitive.Props<string>, "value" | "defaultValue" | "onValueChange"> &
  VariantProps<typeof segmentedVariants> & {
    value?: string
    defaultValue?: string
    onValueChange?: (value: string) => void
  }) {
  const { className, size = "default", value, defaultValue, onValueChange, ref, children, ...props } = useFollowed(given, "value", null)
  const ctx = React.useMemo(() => ({ size: size ?? "default" }), [size])
  const root = React.useRef<HTMLDivElement>(null)
  const fill = React.useRef<HTMLSpanElement>(null)
  useWrap(root)
  useIndicator(root, fill, "[data-checked]")
  return (
    <SegmentedContext.Provider value={ctx}>
      <RadioGroupPrimitive<string>
        ref={useComposedRefs(ref, root)}
        data-slot="segmented"
        data-size={size}
        value={value}
        defaultValue={defaultValue}
        onValueChange={(next) => onValueChange?.(next)}
        className={cn(segmentedVariants({ size }), className)}
        {...props}
      >
        <span ref={fill} aria-hidden data-slot="segmented-indicator" className="pk-segmented-indicator" />
        {children}
      </RadioGroupPrimitive>
    </SegmentedContext.Provider>
  )
}

function SegmentedItem({ className, ...props }: RadioPrimitive.Root.Props<string>) {
  const { size } = React.useContext(SegmentedContext)
  return (
    <RadioPrimitive.Root
      data-slot="segmented-item"
      data-size={size}
      className={cn(
        "pk-segmented-item",
        className
      )}
      {...props}
    />
  )
}

export { Segmented, SegmentedItem, segmentedVariants }
