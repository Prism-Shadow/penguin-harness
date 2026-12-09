"use client"

import * as React from "react"
import { cn } from "../lib/utils"
import { useKitLocale } from "./kit-provider"

type AnimatedNumberProps = Omit<React.ComponentProps<"span">, "children"> & {
  /** The number to show. Changing it counts the display up or down to the new value. */
  value: number
  /** Length of one count, in milliseconds. */
  duration?: number
  /** `Intl.NumberFormat` options, such as `{ style: "percent" }` or `{ notation: "compact" }`. */
  format?: Intl.NumberFormatOptions
  /** The locale of the digits. Defaults to the `KitProvider` locale. */
  locales?: Intl.LocalesArgument
  /** Formats the in-flight value yourself; it is fractional while it moves. Wins over `format`. */
  formatter?: (value: number) => string
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
}

/**
 * A number that counts to its new value when it changes, on the kit's ease-out curve. It renders
 * the value at once on mount (nothing animates on page load), and at once under reduced motion.
 * Screen readers get only the settled value: the moving digits are hidden from them.
 */
function AnimatedNumber({
  value,
  duration = 500,
  format,
  locales,
  formatter,
  className,
  ...props
}: AnimatedNumberProps) {
  const kitLocale = useKitLocale()
  const nf = React.useMemo(
    () => new Intl.NumberFormat(locales ?? (kitLocale === "zh" ? "zh-CN" : "en"), format),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locales, kitLocale, JSON.stringify(format)]
  )
  // In flight, the digits carry no more decimals than the target has, so 12 → 48 never shows 31.417.
  const places = Math.min(4, (String(value).split(".")[1] ?? "").length)
  const show = React.useCallback(
    (n: number) => {
      if (formatter) return formatter(n)
      const factor = 10 ** places
      return nf.format(Math.round(n * factor) / factor)
    },
    [formatter, nf, places]
  )
  const [display, setDisplay] = React.useState(value)
  const from = React.useRef(value)
  const frame = React.useRef(0)

  React.useEffect(() => {
    const start = from.current
    if (start === value || duration <= 0 || prefersReducedMotion()) {
      from.current = value
      setDisplay(value)
      return
    }
    const t0 = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / duration)
      const current = start + (value - start) * easeOut(t)
      from.current = current
      setDisplay(current)
      if (t < 1) frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.current)
  }, [value, duration])

  return (
    <span
      data-slot="animated-number"
      className={cn("pk-animated-number tabular-nums", className)}
      {...props}
    >
      <span aria-hidden="true">{show(display)}</span>
      <span className="sr-only">{show(value)}</span>
    </span>
  )
}

export { AnimatedNumber, type AnimatedNumberProps }
