"use client"

import * as React from "react"
import { CalendarIcon, ClockIcon, XIcon } from "lucide-react"
import type { DateRange, Matcher } from "react-day-picker"
import {
  clampValue,
  dateValue,
  formatDate,
  formatDateRange,
  formatTime,
  hourCycleOf,
  intlLocale,
  nowOnStep,
  parseDate,
  parseDateTime,
  parseTime,
  timeValue,
  type HourCycle,
} from "../lib/date-time"
import { useControllableValue } from "../lib/controlled"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { Calendar } from "./calendar"
import { useKitLocale, useKitStrings } from "./kit-provider"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"
import { TimeWheels } from "./time-wheels"

/** A span of days: both ends `YYYY-MM-DD`, both "" while empty. */
interface DatePickerRange {
  from: string
  to: string
}

interface DatePickerBase {
  className?: string
  id?: string
  /** Posts the value under this name (a range posts `from..to`). */
  name?: string
  placeholder?: string
  disabled?: boolean
  required?: boolean
  /** Adds the clear button while there is a value. Default: on unless `required`. */
  clearable?: boolean
  /** The earliest and latest values that may be picked, in the mode's format, each included. */
  min?: string
  max?: string
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** Where the popover opens against the trigger. */
  align?: "start" | "center" | "end"
  /**
   * `default` is the form field (an Input's height and type); `sm` is the toolbar size, the
   * height, radius and 13px medium text of a sm SelectTrigger beside it.
   */
  size?: "default" | "sm"
  "aria-label"?: string
  "aria-labelledby"?: string
  "aria-describedby"?: string
  "aria-invalid"?: boolean | "true" | "false"
}

interface ClockOptions {
  /** Minutes between the minute wheel's rows: 1, 5, 15… */
  minuteStep?: number
  /** A clock face other than the locale's own. */
  hourCycle?: HourCycle
}

type DatePickerProps = DatePickerBase &
  (
    | {
        /** One day, `YYYY-MM-DD`. A press on a day writes it and closes the popover. */
        mode?: "single"
        value?: string
        defaultValue?: string
        onValueChange?: (value: string) => void
      }
    | {
        /** Two days. Nothing is written until Apply; Cancel and Escape keep the old span. */
        mode: "range"
        value?: DatePickerRange
        defaultValue?: DatePickerRange
        onValueChange?: (value: DatePickerRange) => void
      }
    | ({
        /** A time of day, `HH:mm`, on wheels. Every turn writes at once. */
        mode: "time"
        value?: string
        defaultValue?: string
        onValueChange?: (value: string) => void
      } & ClockOptions)
    | ({
        /** A day and a time, `YYYY-MM-DDTHH:mm`: the calendar, and the time as a pill under it. */
        mode: "datetime"
        value?: string
        defaultValue?: string
        onValueChange?: (value: string) => void
      } & ClockOptions)
  )

const EMPTY_RANGE: DatePickerRange = { from: "", to: "" }

function bounds(min?: string, max?: string): Matcher[] {
  const low = parseDate(min?.slice(0, 10))
  const high = parseDate(max?.slice(0, 10))
  return [...(low ? [{ before: low }] : []), ...(high ? [{ after: high }] : [])]
}

/**
 * A field that picks a date, a date range, a time or a date and time, in a popover from a
 * trigger that reads like a control. The value is a string in the native input's format
 * (`YYYY-MM-DD`, `HH:mm`, `YYYY-MM-DDTHH:mm`, a range `{ from, to }` of dates), "" while empty.
 * It composes `Popover`, `Calendar` and `TimeWheels`; for a picker of your own, compose those as
 * the examples on this page do.
 */
function DatePicker(props: DatePickerProps) {
  const {
    className,
    id,
    name,
    placeholder,
    disabled,
    required,
    clearable,
    min,
    max,
    open: openProp,
    defaultOpen = false,
    onOpenChange,
    align = "start",
    size = "default",
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    "aria-describedby": ariaDescribedBy,
    "aria-invalid": ariaInvalid,
  } = props
  const mode = props.mode ?? "single"
  const t = useKitStrings()
  const locale = intlLocale(useKitLocale())
  const [open, setOpen] = useControllableValue(openProp, defaultOpen, onOpenChange)

  const [single, setSingle] = useControllableValue<string>(
    mode !== "range" ? (props.value as string | undefined) : undefined,
    mode !== "range" ? ((props.defaultValue as string | undefined) ?? "") : "",
    mode !== "range" ? (props.onValueChange as ((v: string) => void) | undefined) : undefined
  )
  const [range, setRange] = useControllableValue<DatePickerRange>(
    mode === "range" ? (props.value as DatePickerRange | undefined) : undefined,
    mode === "range" ? ((props.defaultValue as DatePickerRange | undefined) ?? EMPTY_RANGE) : EMPTY_RANGE,
    mode === "range" ? (props.onValueChange as ((v: DatePickerRange) => void) | undefined) : undefined
  )

  const clock = mode === "time" || mode === "datetime" ? (props as ClockOptions) : {}
  const minuteStep = clock.minuteStep ?? 1
  const cycle = clock.hourCycle ?? hourCycleOf(locale)

  // What the trigger shows.
  let shown = ""
  if (mode === "single") {
    const d = parseDate(single)
    if (d) shown = formatDate(d, locale)
  } else if (mode === "time") {
    const tm = parseTime(single)
    if (tm) shown = formatTime(tm, locale, cycle)
  } else if (mode === "datetime") {
    const dt = parseDateTime(single)
    if (dt) shown = `${formatDate(dt.date, locale)} ${formatTime(dt.time, locale, cycle)}`
  } else {
    const from = parseDate(range.from)
    const to = parseDate(range.to)
    if (from && to) shown = formatDateRange(from, to, locale)
  }
  const empty = shown === ""
  const fallback = {
    single: t.pickDate,
    range: t.pickDateRange,
    time: t.pickTime,
    datetime: t.pickDateTime,
  }[mode]
  const canClear = (clearable ?? !required) && !empty && !disabled
  const Icon = mode === "time" ? ClockIcon : CalendarIcon

  const clear = () => (mode === "range" ? setRange(EMPTY_RANGE) : setSingle(""))

  return (
    <Popover open={open} onOpenChange={(next) => setOpen(next)}>
      <div
        data-slot="date-picker"
        data-mode={mode}
        data-size={size}
        data-empty={empty || undefined}
        className={cn("pk-date-picker relative flex w-full min-w-0 items-center", className)}
      >
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              size={size}
              id={id}
              disabled={disabled}
              aria-label={ariaLabel}
              aria-labelledby={ariaLabelledBy}
              aria-describedby={ariaDescribedBy}
              aria-invalid={ariaInvalid}
            />
          }
          data-slot="date-picker-trigger"
          data-size={size}
          data-empty={empty || undefined}
          data-clearable={canClear || undefined}
          className="pk-date-picker-trigger w-full min-w-0 justify-start text-left"
        >
          <Icon data-icon="inline-start" aria-hidden />
          <span className="pk-date-picker-value min-w-0 flex-1 truncate">{empty ? (placeholder ?? fallback) : shown}</span>
        </PopoverTrigger>
        {canClear ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            data-slot="date-picker-clear"
            aria-label={t.clear}
            onClick={clear}
            className="pk-date-picker-clear absolute"
          >
            <XIcon />
          </Button>
        ) : null}
        {name ? (
          <input
            type="hidden"
            name={name}
            value={mode === "range" ? (range.from && range.to ? `${range.from}..${range.to}` : "") : single}
          />
        ) : null}
      </div>
      <PopoverContent
        data-mode={mode}
        aria-label={ariaLabel ?? placeholder ?? fallback}
        align={align}
        className="pk-date-picker-content w-auto p-0"
      >
        {mode === "single" ? (
          <SinglePanel
            value={single}
            min={min}
            max={max}
            onPick={(v) => {
              setSingle(v)
              setOpen(false)
            }}
          />
        ) : mode === "range" ? (
          <RangePanel
            value={range}
            min={min}
            max={max}
            onCancel={() => setOpen(false)}
            onApply={(v) => {
              setRange(v)
              setOpen(false)
            }}
          />
        ) : mode === "time" ? (
          <TimePanel
            value={single}
            min={min}
            max={max}
            minuteStep={minuteStep}
            hourCycle={cycle}
            onValueChange={setSingle}
            onDone={() => setOpen(false)}
          />
        ) : (
          <DateTimePanel
            value={single}
            min={min}
            max={max}
            minuteStep={minuteStep}
            hourCycle={cycle}
            open={open}
            onValueChange={setSingle}
            onDone={() => setOpen(false)}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}

function DatePickerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="date-picker-footer"
      className={cn("pk-date-picker-footer flex flex-wrap items-center", className)}
      {...props}
    />
  )
}

function SinglePanel({
  value,
  min,
  max,
  onPick,
}: {
  value: string
  min?: string
  max?: string
  onPick: (value: string) => void
}) {
  const t = useKitStrings()
  const selected = parseDate(value)
  const today = new Date()
  const off = bounds(min, max)
  const todayValue = dateValue(today)
  const todayOut = (!!min && todayValue < min.slice(0, 10)) || (!!max && todayValue > max.slice(0, 10))
  return (
    <>
      <Calendar
        mode="single"
        selected={selected}
        defaultMonth={selected}
        disabled={off}
        onSelect={(d) => d && onPick(dateValue(d))}
      />
      <DatePickerFooter>
        <Button variant="ghost" size="sm" disabled={todayOut} onClick={() => onPick(todayValue)}>
          {t.today}
        </Button>
      </DatePickerFooter>
    </>
  )
}

function RangePanel({
  value,
  min,
  max,
  onCancel,
  onApply,
}: {
  value: DatePickerRange
  min?: string
  max?: string
  onCancel: () => void
  onApply: (value: DatePickerRange) => void
}) {
  const t = useKitStrings()
  const locale = intlLocale(useKitLocale())
  const [draft, setDraft] = React.useState<DateRange | undefined>(() => {
    const from = parseDate(value.from)
    return from ? { from, to: parseDate(value.to) } : undefined
  })
  const complete = draft?.from && draft.to
  return (
    <>
      {/* Both ends picked: one span with the shared year and month written once, as on the
          trigger. While an end is missing, two slots with the missing one named. */}
      <div data-slot="date-picker-headline" className="pk-date-picker-headline flex flex-wrap items-baseline">
        {draft?.from && draft.to ? (
          <span>{formatDateRange(draft.from, draft.to, locale)}</span>
        ) : (
          <>
            <span data-empty={!draft?.from || undefined}>{draft?.from ? formatDate(draft.from, locale) : t.startDate}</span>
            <span aria-hidden>–</span>
            <span data-empty={!draft?.to || undefined}>{draft?.to ? formatDate(draft.to, locale) : t.endDate}</span>
          </>
        )}
      </div>
      <Calendar
        mode="range"
        selected={draft}
        defaultMonth={parseDate(value.to) ?? parseDate(value.from)}
        disabled={bounds(min, max)}
        onSelect={setDraft}
      />
      <DatePickerFooter className="justify-end">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t.cancel}
        </Button>
        <Button
          size="sm"
          disabled={!complete}
          onClick={() => draft?.from && draft.to && onApply({ from: dateValue(draft.from), to: dateValue(draft.to) })}
        >
          {t.apply}
        </Button>
      </DatePickerFooter>
    </>
  )
}

function TimePanel({
  value,
  min,
  max,
  minuteStep,
  hourCycle,
  onValueChange,
  onDone,
}: {
  value: string
  min?: string
  max?: string
  minuteStep: number
  hourCycle: HourCycle
  onValueChange: (value: string) => void
  onDone: () => void
}) {
  const t = useKitStrings()
  // Read once per opening, so the wheels hold still while a minute passes.
  const [opening] = React.useState(() => timeValue(nowOnStep(minuteStep)))
  return (
    <>
      <TimeWheels
        className="pk-date-picker-wheels"
        value={parseTime(value) ? value : opening}
        hourCycle={hourCycle}
        minuteStep={minuteStep}
        autoFocus
        onEnter={onDone}
        onValueChange={(v) => onValueChange(clampValue(v, min, max))}
      />
      <DatePickerFooter className="justify-end">
        <Button variant="ghost" size="sm" onClick={onDone}>
          {t.done}
        </Button>
      </DatePickerFooter>
    </>
  )
}

function DateTimePanel({
  value,
  min,
  max,
  minuteStep,
  hourCycle,
  onValueChange,
  onDone,
}: {
  value: string
  min?: string
  max?: string
  minuteStep: number
  hourCycle: HourCycle
  open: boolean
  onValueChange: (value: string) => void
  onDone: () => void
}) {
  const t = useKitStrings()
  const locale = intlLocale(useKitLocale())
  const [wheels, setWheels] = React.useState(false)
  const held = parseDateTime(value)
  const [opening] = React.useState(() => nowOnStep(minuteStep))
  const time = held?.time ?? opening
  const today = new Date()
  const write = (date: Date, at = time) => onValueChange(clampValue(`${dateValue(date)}T${timeValue(at)}`, min, max))
  const todayValue = dateValue(today)
  const todayOut = (!!min && todayValue < min.slice(0, 10)) || (!!max && todayValue > max.slice(0, 10))
  return (
    <>
      <div className="pk-date-picker-stage grid">
        <Calendar
          mode="single"
          selected={held?.date}
          defaultMonth={held?.date}
          disabled={bounds(min, max)}
          onSelect={(d) => d && write(d)}
          className={cn("col-start-1 row-start-1", wheels && "invisible")}
        />
        {wheels ? (
          <TimeWheels
            className="pk-date-picker-wheels col-start-1 row-start-1 self-center"
            value={timeValue(time)}
            hourCycle={hourCycle}
            minuteStep={minuteStep}
            autoFocus
            onEnter={onDone}
            onValueChange={(v) => write(held?.date ?? today, parseTime(v))}
          />
        ) : null}
      </div>
      <DatePickerFooter className="justify-between">
        <Button variant="ghost" size="sm" disabled={todayOut} onClick={() => write(today)}>
          {t.today}
        </Button>
        <span className="flex items-center gap-1">
          <Button
            variant="secondary"
            size="sm"
            data-slot="date-picker-time"
            aria-pressed={wheels}
            aria-label={`${t.time} ${formatTime(time, locale, hourCycle)}`}
            onClick={() => setWheels((w) => !w)}
            className="pk-date-picker-time"
          >
            {formatTime(time, locale, hourCycle)}
          </Button>
          <Button variant="ghost" size="sm" onClick={onDone}>
            {t.done}
          </Button>
        </span>
      </DatePickerFooter>
    </>
  )
}

export { DatePicker, type DatePickerProps, type DatePickerRange }
