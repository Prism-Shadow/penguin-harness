"use client"

import * as React from "react"
import { Radio as RadioPrimitive } from "@base-ui/react/radio"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"
import { StarIcon } from "lucide-react"
import { cva, type VariantProps } from "class-variance-authority"
import { useShown } from "../lib/controlled"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"

const ratingVariants = cva("pk-rating inline-flex w-fit items-center", {
  variants: {
    size: {
      default: "pk-rating-size-default",
      sm: "pk-rating-size-sm",
      lg: "pk-rating-size-lg",
    },
  },
  defaultVariants: { size: "default" },
})

/**
 * A row of stars for a 1–`max` score. It is a radio group: one tab stop, the arrow keys move the
 * score (Home and End to the first and last star), and each star is named "3 of 5". Hovering previews a score; `readOnly` shows one without
 * taking input. The value is a number, `0` while nothing is picked.
 */
function Rating({
  className,
  value,
  defaultValue,
  onValueChange,
  max = 5,
  size = "default",
  readOnly,
  disabled,
  icon,
  onKeyDown,
  ...props
}: Omit<RadioGroupPrimitive.Props<number>, "value" | "defaultValue" | "onValueChange" | "children"> &
  VariantProps<typeof ratingVariants> & {
    value?: number
    defaultValue?: number
    onValueChange?: (value: number) => void
    /** How many stars. */
    max?: number
    /** Another glyph than the star (a heart, a flame); it is filled when on. */
    icon?: React.ReactElement
  }) {
  const t = useKitStrings()
  const [inner, setInner] = React.useState(defaultValue ?? 0)
  const current = useShown(value, inner, defaultValue ?? 0)
  const [hover, setHover] = React.useState<number | null>(null)
  const shown = hover ?? current
  const still = readOnly || disabled
  return (
    <RadioGroupPrimitive
      data-slot="rating"
      data-size={size}
      value={current === 0 ? null : current}
      onValueChange={(next) => {
        const n = Number(next)
        if (value === undefined) setInner(n)
        onValueChange?.(n)
      }}
      readOnly={readOnly}
      disabled={disabled}
      onPointerLeave={() => setHover(null)}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (still || event.defaultPrevented || (event.key !== "Home" && event.key !== "End")) return
        const items = event.currentTarget.querySelectorAll<HTMLElement>("[data-slot=rating-item]")
        const target = items[event.key === "Home" ? 0 : items.length - 1]
        if (!target) return
        event.preventDefault()
        target.focus()
        target.click()
      }}
      className={cn(ratingVariants({ size }), className)}
      {...props}
    >
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <RadioPrimitive.Root
          key={n}
          value={n}
          data-slot="rating-item"
          data-filled={n <= shown || undefined}
          aria-label={t.ratingLabel.replace("{value}", String(n)).replace("{max}", String(max))}
          onPointerEnter={still ? undefined : () => setHover(n)}
          className="pk-rating-item inline-flex shrink-0 items-center justify-center outline-none data-disabled:pointer-events-none data-readonly:pointer-events-none"
        >
          {icon ?? <StarIcon aria-hidden />}
        </RadioPrimitive.Root>
      ))}
    </RadioGroupPrimitive>
  )
}

export { Rating, ratingVariants }
