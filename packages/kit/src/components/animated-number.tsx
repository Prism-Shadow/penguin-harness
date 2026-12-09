"use client"

import * as React from "react"
import { cn } from "../lib/utils"
import { useKitLocale } from "./kit-provider"

type AnimatedNumberProps = Omit<React.ComponentProps<"span">, "children"> & {
  /** The number to show. Changing it counts the display up or down to the new value. */
  value: number
  /** Length of one count, in milliseconds. Defaults to the `--duration-enter` token (200ms). */
  duration?: number
  /** `Intl.NumberFormat` options, such as `{ style: "percent" }` or `{ notation: "compact" }`. */
  format?: Intl.NumberFormatOptions
  /** The locale of the digits. Defaults to the `KitProvider` locale. */
  locales?: Intl.LocalesArgument
  /** Formats the in-flight value yourself; it is fractional while it moves. Wins over `format`. */
  formatter?: (value: number) => string
}

/** A CSS `cubic-bezier(x1, y1, x2, y2)` as a function of time (Newton's method, then bisection). */
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const a = (p1: number, p2: number) => 1 - 3 * p2 + 3 * p1
  const b = (p1: number, p2: number) => 3 * p2 - 6 * p1
  const c = (p1: number) => 3 * p1
  const at = (t: number, p1: number, p2: number) => ((a(p1, p2) * t + b(p1, p2)) * t + c(p1)) * t
  const slope = (t: number, p1: number, p2: number) => 3 * a(p1, p2) * t * t + 2 * b(p1, p2) * t + c(p1)
  return (x: number) => {
    if (x <= 0 || x >= 1) return x <= 0 ? 0 : 1
    let t = x
    for (let i = 0; i < 8; i++) {
      const dx = at(t, x1, x2) - x
      const d = slope(t, x1, x2)
      if (Math.abs(dx) < 1e-6) return at(t, y1, y2)
      if (Math.abs(d) < 1e-6) break
      t -= dx / d
    }
    let lo = 0
    let hi = 1
    t = x
    while (hi - lo > 1e-6) {
      if (at(t, x1, x2) < x) lo = t
      else hi = t
      t = (lo + hi) / 2
    }
    return at(t, y1, y2)
  }
}

/** The kit's one curve, `--ease-out`: cubic-bezier(0.23, 1, 0.32, 1). */
const easeOut = cubicBezier(0.23, 1, 0.32, 1)

/** `--duration-enter` from the style sheet, in ms (200 when it cannot be read). */
function enterDuration() {
  if (typeof window === "undefined") return 200
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--duration-enter").trim()
  const ms = raw.endsWith("ms") ? parseFloat(raw) : raw.endsWith("s") ? parseFloat(raw) * 1000 : NaN
  return Number.isFinite(ms) ? ms : 200
}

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
  duration: durationProp,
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
    const duration = durationProp ?? enterDuration()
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
  }, [value, durationProp])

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
