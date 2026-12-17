"use client"

import * as React from "react"
import { addDays } from "date-fns"
import { CalendarIcon } from "lucide-react"
import { type DateRange } from "react-day-picker"

import {
  Button,
  Calendar,
  Field,
  FieldLabel,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { today } from "../blocks/demo-data"

/**
 * The range in the page's language, the shared parts written once, as the DatePicker field writes
 * it: "Jun 30 – Jul 7, 2026", or 「2026 年 6 月 30 日至 7 月 7 日」 (Chinese formatRange falls back to
 * slashes, so it is composed here).
 */
function formatRange(from: Date, to: Date | undefined, locale: string) {
  const day = { year: "numeric", month: "short", day: "numeric" } as const
  if (locale !== "zh") {
    const dates = new Intl.DateTimeFormat("en-US", day)
    return to ? dates.formatRange(from, to) : dates.format(from)
  }
  const zhDay = (d: Date) => `${d.getMonth() + 1} 月 ${d.getDate()} 日`
  const start = `${from.getFullYear()} 年 ${zhDay(from)}`
  if (!to || to.toDateString() === from.toDateString()) return start
  const end =
    to.getFullYear() !== from.getFullYear()
      ? `${to.getFullYear()} 年 ${zhDay(to)}`
      : to.getMonth() !== from.getMonth()
        ? zhDay(to)
        : `${to.getDate()} 日`
  return `${start}至 ${end}`
}

export function DatePickerWithRange() {
  const locale = useKitLocale()
  const [date, setDate] = React.useState<DateRange | undefined>({
    from: today,
    to: addDays(today, 7),
  })

  return (
    <Field className="mx-auto w-60">
      <FieldLabel htmlFor="date-picker-range">Runs between</FieldLabel>
      <Popover>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              id="date-picker-range"
              data-empty={!date?.from}
              className="justify-start px-2.5 font-normal data-[empty=true]:text-muted-foreground"
            />
          }
        >
          <CalendarIcon data-icon="inline-start" />
          {date?.from ? (
            formatRange(date.from, date.to, locale)
          ) : (
            <span>Pick a date</span>
          )}
        </PopoverTrigger>
        <PopoverContent aria-label="Choose a date range" className="w-auto p-0" align="start">
          <Calendar
            mode="range"
            defaultMonth={date?.from}
            today={today}
            selected={date}
            onSelect={setDate}
            numberOfMonths={2}
          />
        </PopoverContent>
      </Popover>
    </Field>
  )
}
