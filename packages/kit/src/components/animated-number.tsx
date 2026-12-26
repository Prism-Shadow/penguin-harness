"use client"

import * as React from "react"
import { cn } from "../lib/utils"
import { spring as springs, type SpringPreset } from "../lib/spring"
import { useKitLocale } from "./kit-provider"

type AnimatedNumberProps = Omit<React.ComponentProps<"span">, "children"> & {
  /** The number to show. Changing it counts the display up or down to the new value. */
  value: number
  /** The spring it counts on. Defaults to `spring.effects.default` (settles in about 230ms). */
  spring?: SpringPreset
  /** `Intl.NumberFormat` options, such as `{ style: "percent" }` or `{ notation: "compact" }`. */
  format?: Intl.NumberFormatOptions
  /** The locale of the digits. Defaults to the `KitProvider` locale. */
  locales?: Intl.LocalesArgument
  /** Formats the in-flight value yourself; it is fractional while it moves. Wins over `format`. */
  formatter?: (value: number) => string
}

/**
 * One step of a damped spring toward `target`, integrated in 1ms steps (semi-implicit Euler). The
 * same physics as the `--ease-spring-*` tokens; done here rather than through `motion` so a number
 * costs no dependency.
 */
function stepSpring(
  state: { x: number; v: number },
  target: number,
  dtMs: number,
  { stiffness, damping, mass }: SpringPreset
) {
  let { x, v } = state
  for (let i = 0; i < dtMs; i++) {
    const a = (-stiffness * (x - target) - damping * v) / mass
    v += a * 0.001
    x += v * 0.001
  }
  return { x, v }
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
}

/**
 * A number that counts to its new value when it changes, on the effects spring. A new value
 * mid-count retargets with the current speed, so a counter that ticks fast never restarts. It
 * renders the value at once on mount (nothing animates on page load), and at once under reduced
 * motion.
 * Screen readers get only the settled value: the moving digits are hidden from them.
 */
function AnimatedNumber({
  value,
  spring = springs.effects.default,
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
  // The spring's position and speed, kept across renders so a new target picks up mid-flight.
  const state = React.useRef({ x: value, v: 0 })
  const frame = React.useRef(0)
  const { stiffness, damping, mass } = spring

  React.useEffect(() => {
    if (value === state.current.x || prefersReducedMotion()) {
      state.current = { x: value, v: 0 }
      setDisplay(value)
      return
    }
    // At rest once it is within half the last shown digit, where it already rounds to the
    // target, and slow: settling earlier would show the last digits snap.
    const restDelta = 0.5 / 10 ** places
    let last = performance.now()
    const tick = (now: number) => {
      // A dropped frame is caught up in 1ms steps; a tab that was hidden does not replay seconds.
      const dt = Math.min(64, Math.max(1, Math.round(now - last)))
      last = now
      const next = stepSpring(state.current, value, dt, { type: "spring", stiffness, damping, mass })
      if (Math.abs(next.x - value) < restDelta && Math.abs(next.v) < restDelta * 20) {
        state.current = { x: value, v: 0 }
        setDisplay(value)
        return
      }
      state.current = next
      setDisplay(next.x)
      frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.current)
  }, [value, stiffness, damping, mass, places])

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
