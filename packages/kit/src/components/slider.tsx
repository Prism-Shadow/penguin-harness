import type * as React from "react"
import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import { useFollowed } from "../lib/controlled"
import { cn } from "../lib/utils"

/**
 * Marks the press that starts a drag (`data-press`) until the pointer moves, so CSS can glide the
 * thumb to where the track was clicked and then follow the pointer 1:1 (Base UI marks both as
 * `data-dragging`).
 */
const pressHandlers = {
  onPointerDown(e: React.PointerEvent<HTMLElement>) {
    e.currentTarget.dataset.press = ""
    const x = e.clientX
    const y = e.clientY
    const el = e.currentTarget
    const end = (ev: PointerEvent) => {
      if (ev.type === "pointermove" && Math.hypot(ev.clientX - x, ev.clientY - y) < 3) return
      delete el.dataset.press
      window.removeEventListener("pointermove", end)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", end)
    }
    window.addEventListener("pointermove", end)
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", end)
  },
}

function Slider(given: SliderPrimitive.Root.Props & {
  /** Names each thumb by index; defaults to the slider's own `aria-label`, numbered when there are several thumbs. */
  getAriaLabel?: (index: number) => string
  /** Each thumb's value as read aloud ("0:42 / 3:10"); `aria-valuetext` on the slider is handed to its thumb too. */
  getAriaValueText?: (formattedValue: string, value: number, index: number) => string
  "aria-valuetext"?: string
  /**
   * A finger may scroll the page over the slider, across its direction. The press has set a value by
   * then, and the browser ends it with `pointercancel`: put the value back there.
   */
  scrollsPage?: boolean
}) {
  const {
    className,
    defaultValue,
    value,
    min = 0,
    max = 100,
    getAriaLabel,
    getAriaValueText,
    "aria-valuetext": ariaValueText,
    scrollsPage = false,
    ...props
  } = useFollowed(given, "value", given.min ?? 0)
  const _values = Array.isArray(value)
    ? value
    : Array.isArray(defaultValue)
      ? defaultValue
      : // A plain number, or none: one thumb, which Base UI gives the value.
        [min]
  // Base UI names the thumbs' range inputs, not the root group, so the root's label is handed down.
  const ariaLabel = props["aria-label"]
  const ariaLabelledBy = props["aria-labelledby"]
  const thumbLabel =
    getAriaLabel ??
    (ariaLabel
      ? (index: number) => (_values.length > 1 ? `${ariaLabel} (${index + 1}/${_values.length})` : ariaLabel)
      : undefined)

  return (
    <SliderPrimitive.Root
      className={cn("data-horizontal:w-full data-vertical:h-full", className)}
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      thumbAlignment="edge"
      {...props}
    >
      <SliderPrimitive.Control
        {...pressHandlers}
        onFocusCapture={(e) => {
          try {
            e.currentTarget.toggleAttribute("data-focus-visible", (e.target as Element).matches(":focus-visible"))
          } catch {
            // jsdom fallback
          }
        }}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            e.currentTarget.removeAttribute("data-focus-visible")
          }
        }}
        className={cn(
          "pk-slider relative flex w-full items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:w-auto data-vertical:flex-col",
          scrollsPage ? "touch-pan-y data-vertical:touch-pan-x" : "touch-none"
        )}
      >
        <SliderPrimitive.Track
          data-slot="slider-track"
          className="pk-slider-track relative grow overflow-hidden select-none"
        >
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className="pk-slider-range select-none data-horizontal:h-full data-vertical:w-full"
          />
        </SliderPrimitive.Track>
        {Array.from({ length: _values.length }, (_, index) => (
          <SliderPrimitive.Thumb
            data-slot="slider-thumb"
            key={index}
            getAriaLabel={thumbLabel}
            getAriaValueText={getAriaValueText}
            aria-valuetext={ariaValueText}
            aria-labelledby={thumbLabel ? undefined : ariaLabelledBy}
            className="pk-slider-thumb block shrink-0 select-none disabled:pointer-events-none disabled:opacity-50"
          />
        ))}
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider }
