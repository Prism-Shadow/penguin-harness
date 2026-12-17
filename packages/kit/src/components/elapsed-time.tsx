"use client"

import * as React from "react"
import { cn } from "../lib/utils"
import { useKitLocale } from "./kit-provider"

type TimeValue = Date | number | string
type DurationFormat = "short" | "clock" | ((milliseconds: number) => React.ReactNode)

const toMs = (t: TimeValue) => (t instanceof Date ? t.getTime() : typeof t === "string" ? Date.parse(t) : t)
const pad = (n: number) => String(n).padStart(2, "0")
/** A reading's width in `ch`: a CJK unit (秒) is about two digits wide. */
const chWidth = (text: string) => [...text].reduce((n, c) => n + (/[\u3000-\u9fff]/.test(c) ? 2 : 1), 0)

/**
 * A duration as text. `short` reads `850ms`, `12.3s`, `1m 05s`, `1h 02m` (with `locale: "zh"`,
 * `850 毫秒`, `12.3 秒`, `1 分 05 秒`, `1 小时 02 分`); with `live` it drops the tenth and the
 * milliseconds, so a ticking clock changes once a second. `clock` reads `00:12`, `1:02:03`.
 */
function formatDuration(
  ms: number,
  format: "short" | "clock" = "short",
  { live = false, locale = "en" }: { live?: boolean; locale?: "en" | "zh" } = {}
) {
  const total = Math.max(0, ms)
  if (format === "clock") {
    const s = Math.floor(total / 1000)
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`
  }
  const zh = locale === "zh"
  const [ms_, sec, min, hr] = zh ? [" 毫秒", " 秒", " 分", " 小时"] : ["ms", "s", "m", "h"]
  if (total < 1000) return live ? `0${sec}` : `${Math.round(total)}${ms_}`
  if (total < 60_000) return live ? `${Math.floor(total / 1000)}${sec}` : `${(Math.floor(total / 100) / 10).toFixed(1)}${sec}`
  const s = Math.floor(total / 1000)
  if (s < 3600) return `${Math.floor(s / 60)}${min} ${pad(s % 60)}${sec}`
  return `${Math.floor(s / 3600)}${hr} ${pad(Math.floor((s % 3600) / 60))}${min}`
}

/** An ISO 8601 duration for `<time dateTime>`: `PT1M5S`. */
function isoDuration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}${s % 60}S`
}

/** The current time, updated every `interval` ms while `enabled`. */
function useNow(enabled: boolean, interval: number) {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!enabled) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(id)
  }, [enabled, interval])
  return now
}

type ElapsedTimeProps = Omit<React.ComponentProps<"time">, "children"> & {
  /** When the work started. Defaults to when the component mounted; pass it so a remount does not restart the clock. */
  startTime?: TimeValue
  /** When the work ended. With it the duration is final and the clock stops. */
  endTime?: TimeValue
  /** Keep ticking. Turn it off to hold the last value when no `endTime` is known. */
  running?: boolean
  /** A settled earlier segment, in milliseconds, that the clock counts on top of. */
  offset?: number
  /** `short` (`12s`, `1m 05s`), `clock` (`01:05`), or your own function of the milliseconds. */
  format?: DurationFormat
  /** Milliseconds between two updates. */
  interval?: number
}

/**
 * How long something has been running, ticking once a second; with `endTime`, the final duration.
 * A start time from a server may be ahead of the local clock: a negative span reads as zero.
 * It is a `<time>`, not a live region, so screen readers are not told every second.
 */
function ElapsedTime({
  startTime,
  endTime,
  running = true,
  offset = 0,
  format = "short",
  interval = 1000,
  className,
  ...props
}: ElapsedTimeProps) {
  const locale = useKitLocale()
  const [mounted] = React.useState(() => Date.now())
  const start = startTime != null ? toMs(startTime) : mounted
  const ticking = running && endTime == null
  const now = useNow(ticking, interval)
  const end = endTime != null ? toMs(endTime) : now
  const ms = Math.max(0, offset) + Math.max(0, end - start)
  const text =
    typeof format === "function" ? format(ms) : formatDuration(ms, format, { live: ticking, locale })
  return (
    <time
      data-slot="elapsed-time"
      data-running={ticking ? "" : undefined}
      dateTime={isoDuration(ms)}
      className={cn("pk-elapsed-time tabular-nums", className)}
      {...props}
    >
      {text}
    </time>
  )
}

type CountdownProps = Omit<React.ComponentProps<"time">, "children"> & {
  /** When the countdown reaches zero. */
  to: TimeValue
  /** `clock` (`00:09`), `short` (`9s`), or your own function of the milliseconds left. */
  format?: DurationFormat
  /** Called once when it reaches zero. */
  onComplete?: () => void
}

/**
 * The time left until `to`, ticking once a second and stopping at zero. Its box is as wide as the
 * first, widest reading, so `10` ticking down to `9` moves nothing after it, neither the words
 * that follow nor a button at the line's end. A `clock` reading keeps one width and aligns to the
 * end; any other starts at the start, so the spare width of `9s` falls after it, not inside the
 * sentence before it. Not a live region: announce the phase changes
 * yourself ("Retrying now"), never the seconds.
 */
function Countdown({ to, format = "clock", onComplete, className, style, ...props }: CountdownProps) {
  const locale = useKitLocale()
  const target = toMs(to)
  const [done, setDone] = React.useState(() => target <= Date.now())
  const now = useNow(!done, 250)
  const left = Math.max(0, target - now)
  // Round up, so the last second reads 1 until it is over, never 0 a second early.
  const shown = Math.ceil(left / 1000) * 1000
  React.useEffect(() => {
    setDone(target <= Date.now())
  }, [target])
  const completed = React.useRef(false)
  React.useEffect(() => {
    if (left > 0) {
      completed.current = false
      return
    }
    setDone(true)
    if (!completed.current) {
      completed.current = true
      onComplete?.()
    }
  }, [left, onComplete])
  const text = typeof format === "function" ? format(shown) : formatDuration(shown, format, { live: true, locale })
  // The width of the widest reading this wait will show: its first.
  const [width, setWidth] = React.useState(() => chWidth(String(text)))
  React.useEffect(() => {
    const first = Math.ceil(Math.max(0, target - Date.now()) / 1000) * 1000
    setWidth(typeof format === "function" ? 0 : chWidth(formatDuration(first, format, { live: true, locale })))
  }, [target, format, locale])
  return (
    <time
      data-slot="countdown"
      dateTime={isoDuration(shown)}
      className={cn("pk-countdown inline-block tabular-nums", format === "clock" ? "text-end" : "text-start", className)}
      style={{ minWidth: `${width}ch`, ...style }}
      {...props}
    >
      {text}
    </time>
  )
}

export { ElapsedTime, Countdown, formatDuration, type ElapsedTimeProps, type CountdownProps }
