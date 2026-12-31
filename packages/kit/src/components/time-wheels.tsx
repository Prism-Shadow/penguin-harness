"use client"

import * as React from "react"
import {
  type ClockTime,
  type HourCycle,
  dayPeriodNames,
  hourCycleOf,
  intlLocale,
  parseTime,
  periodFirst,
  timeValue,
} from "../lib/date-time"
import { prefersReducedMotion } from "../lib/presence"
import { useShown } from "../lib/controlled"
import { cn } from "../lib/utils"

import { useKitLocale, useKitStrings } from "./kit-provider"

interface WheelOption {
  value: number
  label: string
}

const SETTLE_MS = 120
const TYPEAHEAD_MS = 800
const DRAG_SLOP = 4
const PAGE_ROWS = 5
const NOTCH_PX = 40
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const pad = (n: number) => String(n).padStart(2, "0")

function typedOption(options: WheelOption[], typed: string) {
  if (/^\d+$/.test(typed)) return options.find((o) => o.value === Number(typed))
  const text = typed.toLowerCase()
  return options.find((o) => o.label.toLowerCase().startsWith(text))
}

function typedMayGoOn(options: WheelOption[], typed: string, match: WheelOption) {
  const text = typed.toLowerCase()
  return options.some(
    (o) =>
      o !== match &&
      [String(o.value), o.label.toLowerCase()].some((n) => n.length > text.length && n.startsWith(text))
  )
}

/**
 * One wheel: a column of values that scrolls under the shared band, each snapping to the band. A
 * `spinbutton`: ↑ / ↓ step a row, Page Up / Page Down five, Home / End the ends; typed digits or
 * letters jump to the row they spell, then hand the keys to the next wheel ("1430" sets 14:30);
 * Enter takes the row and calls `onEnter`. A mouse wheel moves one row a notch, a trackpad one row
 * per row of travel; a mouse drags it; a finger scrolls it natively and it settles on a row.
 */
function WheelColumn({
  label,
  options,
  value,
  onChange,
  autoFocus,
  onEnter,
}: {
  label: string
  options: WheelOption[]
  value: number
  onChange: (value: number) => void
  autoFocus?: boolean
  onEnter?: () => void
}) {
  const scroller = React.useRef<HTMLDivElement>(null)
  const found = options.findIndex((o) => o.value === value)
  const index = found < 0 ? 0 : found
  const current = options[index]
  const latest = React.useRef({ options, value, onChange })
  latest.current = { options, value, onChange }
  const settleTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  const drag = React.useRef<{ y: number; top: number; moved: boolean } | null>(null)
  const [dragging, setDragging] = React.useState(false)
  const draggedLast = React.useRef(false)
  const typed = React.useRef({ text: "", at: 0 })
  const drawn = React.useRef(false)
  const aimed = React.useRef<number | null>(null)
  const travelled = React.useRef(0)
  /** The next value change came from the wheel: glide to it. Keys and outside changes jump. */
  const glide = React.useRef(false)

  const rowHeight = () => scroller.current?.querySelector<HTMLElement>("[data-row]")?.offsetHeight || 32

  const scrollToRow = (row: number, smooth: boolean) => {
    const el = scroller.current
    if (!el) return
    const top = row * rowHeight()
    if (Math.abs(el.scrollTop - top) < 1) return
    const reduced = prefersReducedMotion(el)
    if (smooth && !reduced && typeof el.scrollTo === "function") el.scrollTo({ top, behavior: "smooth" })
    else el.scrollTop = top
  }

  const settle = () => {
    clearTimeout(settleTimer.current)
    const el = scroller.current
    if (!el || drag.current?.moved) return
    const { options: rows, value: held, onChange: report } = latest.current
    const row = clamp(Math.round(el.scrollTop / rowHeight()), 0, rows.length - 1)
    scrollToRow(row, true)
    if (rows[row] && rows[row].value !== held) report(rows[row].value)
  }

  React.useLayoutEffect(() => {
    aimed.current = null
    if (drag.current?.moved) return
    scrollToRow(index, drawn.current && glide.current)
    glide.current = false
    drawn.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  React.useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return
      event.preventDefault()
      const { options: rows, value: held, onChange: report } = latest.current
      const row = rowHeight()
      const pixels = event.deltaY * (event.deltaMode === 0 ? 1 : row)
      let steps: number
      if (event.deltaMode !== 0 || Math.abs(pixels) >= NOTCH_PX) {
        steps = Math.sign(pixels)
        travelled.current = 0
      } else {
        travelled.current += pixels
        steps = Math.trunc(travelled.current / row)
        travelled.current -= steps * row
      }
      if (steps === 0) return
      const at = aimed.current ?? Math.max(0, rows.findIndex((o) => o.value === held))
      const next = clamp(at + steps, 0, rows.length - 1)
      aimed.current = next
      glide.current = true
      if (rows[next].value !== held) report(rows[next].value)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  React.useEffect(() => {
    if (autoFocus) requestAnimationFrame(() => scroller.current?.focus({ preventScroll: true }))
    return () => clearTimeout(settleTimer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div
      ref={scroller}
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuenow={current?.value}
      aria-valuetext={current?.label}
      aria-valuemin={options[0]?.value}
      aria-valuemax={options[options.length - 1]?.value}
      data-slot="time-wheels-column"
      data-dragging={dragging || undefined}
      onScroll={() => {
        clearTimeout(settleTimer.current)
        settleTimer.current = setTimeout(settle, SETTLE_MS)
      }}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return
        const last = options.length - 1
        const to = (
          {
            // A spinbutton: up raises the value.
            ArrowUp: index + 1,
            ArrowDown: index - 1,
            PageUp: index + PAGE_ROWS,
            PageDown: index - PAGE_ROWS,
            Home: 0,
            End: last,
          } as Record<string, number>
        )[event.key]
        if (to !== undefined) {
          event.preventDefault()
          const o = options[clamp(to, 0, last)]
          if (o && o.value !== value) onChange(o.value)
          return
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          if (current) onChange(current.value)
          if (event.key === "Enter") onEnter?.()
          return
        }
        if (event.key.length !== 1 || event.key.trim() === "") return
        const now = Date.now()
        const text = (now - typed.current.at < TYPEAHEAD_MS ? typed.current.text : "") + event.key
        typed.current = { text, at: now }
        const match = typedOption(options, text)
        if (!match) return
        event.preventDefault()
        if (match.value !== value) onChange(match.value)
        if (typedMayGoOn(options, text, match)) return
        typed.current = { text: "", at: 0 }
        const self = event.currentTarget
        const wheels = [...(self.parentElement?.querySelectorAll<HTMLElement>(':scope > [role="spinbutton"]') ?? [])]
        wheels[wheels.indexOf(self) + 1]?.focus({ preventScroll: true })
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse" || event.button !== 0) return
        draggedLast.current = false
        drag.current = { y: event.clientY, top: event.currentTarget.scrollTop, moved: false }
      }}
      onPointerMove={(event) => {
        const held = drag.current
        if (!held) return
        const dy = event.clientY - held.y
        if (!held.moved) {
          if (Math.abs(dy) < DRAG_SLOP) return
          held.moved = true
          setDragging(true)
          event.currentTarget.setPointerCapture?.(event.pointerId)
        }
        event.currentTarget.scrollTop = held.top - dy
      }}
      onPointerUp={(event) => {
        const held = drag.current
        drag.current = null
        if (!held?.moved) return
        event.currentTarget.releasePointerCapture?.(event.pointerId)
        draggedLast.current = true
        setDragging(false)
        settle()
      }}
      onPointerCancel={() => {
        drag.current = null
        setDragging(false)
      }}
      className="pk-time-wheels-column group/wheel no-scrollbar relative overflow-y-auto overscroll-contain outline-none"
    >
      <div aria-hidden className="pk-time-wheels-spacer" />
      {options.map((o, row) => (
        <div
          key={o.value}
          data-row=""
          data-current={row === index || undefined}
          aria-hidden
          onClick={() => {
            if (draggedLast.current) {
              draggedLast.current = false
              return
            }
            onChange(o.value)
          }}
          className="pk-time-wheels-row flex snap-center items-center justify-center whitespace-nowrap"
        >
          {o.label}
        </div>
      ))}
      <div aria-hidden className="pk-time-wheels-spacer" />
    </div>
  )
}

const HOURS_24 = Array.from({ length: 24 }, (_, h) => ({ value: h, label: pad(h) }))
const HOURS_12 = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))

function minuteOptions(step: number, held: number) {
  const every = Math.max(1, Math.floor(step))
  const minutes = new Set([held])
  for (let m = 0; m < 60; m += every) minutes.add(m)
  return [...minutes].sort((a, b) => a - b).map((m) => ({ value: m, label: pad(m) }))
}

/**
 * Hour and minute wheels under one band, after iOS, plus a day-period wheel on a 12-hour clock,
 * placed where the locale writes it (2:30 PM, 下午2:30). The value is `HH:mm`; every turn of a
 * wheel reports at once. The clock face is the locale's unless `hourCycle` names one; minutes run
 * on `minuteStep`, and a held minute off the step still shows as itself.
 */
function TimeWheels({
  className,
  value,
  defaultValue,
  onValueChange,
  hourCycle,
  minuteStep = 1,
  autoFocus,
  onEnter,
  ...props
}: Omit<React.ComponentProps<"div">, "defaultValue" | "onChange"> & {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  hourCycle?: HourCycle
  minuteStep?: number
  /** The hour wheel takes the focus when drawn. */
  autoFocus?: boolean
  /** Enter on a wheel: what comes next (close the popover). */
  onEnter?: () => void
}) {
  const t = useKitStrings()
  const locale = intlLocale(useKitLocale())
  const [inner, setInner] = React.useState(defaultValue ?? "00:00")
  const time: ClockTime = parseTime(useShown(value ?? undefined, inner, defaultValue ?? "00:00")) ?? { hour: 0, minute: 0 }
  const cycle = hourCycle ?? hourCycleOf(locale)
  const set = (next: ClockTime) => {
    const v = timeValue(next)
    if (value == null) setInner(v)
    onValueChange?.(v)
  }
  const minute = (
    <WheelColumn
      key="minute"
      label={t.minute}
      options={minuteOptions(minuteStep, time.minute)}
      value={time.minute}
      onChange={(m) => set({ hour: time.hour, minute: m })}
      onEnter={onEnter}
    />
  )
  let columns: React.ReactNode[]
  if (cycle === "h23") {
    columns = [
      <WheelColumn
        key="hour"
        label={t.hour}
        options={HOURS_24}
        value={time.hour}
        onChange={(h) => set({ hour: h, minute: time.minute })}
        autoFocus={autoFocus}
        onEnter={onEnter}
      />,
      minute,
    ]
  } else {
    const pm = time.hour >= 12 ? 1 : 0
    const [amName, pmName] = dayPeriodNames(locale)
    const hour = (
      <WheelColumn
        key="hour"
        label={t.hour}
        options={HOURS_12}
        value={time.hour % 12 === 0 ? 12 : time.hour % 12}
        onChange={(h) => set({ hour: (h % 12) + pm * 12, minute: time.minute })}
        autoFocus={autoFocus}
        onEnter={onEnter}
      />
    )
    const period = (
      <WheelColumn
        key="period"
        label={t.dayPeriod}
        options={[
          { value: 0, label: amName },
          { value: 1, label: pmName },
        ]}
        value={pm}
        onChange={(p) => set({ hour: (time.hour % 12) + p * 12, minute: time.minute })}
        onEnter={onEnter}
      />
    )
    columns = periodFirst(locale) ? [period, hour, minute] : [hour, minute, period]
  }
  return (
    <div
      data-slot="time-wheels"
      className={cn("pk-time-wheels relative flex items-center justify-center", className)}
      {...props}
    >
      <span aria-hidden className="pk-time-wheels-band pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2" />
      {columns}
    </div>
  )
}

export { TimeWheels }
