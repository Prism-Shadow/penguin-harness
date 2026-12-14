"use client"

import * as React from "react"
import { addDays } from "date-fns"
import { CalendarIcon } from "lucide-react"
import { type DateRange } from "react-day-picker"

import { Button, useKitLocale } from "@prismshadow/penguin-kit"
import { Calendar } from "@prismshadow/penguin-kit"
import { Field, FieldLabel } from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

import { today } from "../blocks/demo-data"

/**
 * The range in the page's language: "Jun 30 – Jul 7, 2026", or 「2026年6月30日 – 7月7日」
 * (Chinese formatRange falls back to slashes, so the two ends are written out).
 */
function formatRange(from: Date, to: Date | undefined, locale: string) {
  const day = { year: "numeric", month: "short", day: "numeric" } as const
  if (locale !== "zh") {
    const dates = new Intl.DateTimeFormat("en-US", day)
    return to ? dates.formatRange(from, to) : dates.format(from)
  }
  const start = from.toLocaleDateString("zh-CN", day)
  if (!to) return start
  const sameYear = to.getFullYear() === from.getFullYear()
  return `${start} – ${to.toLocaleDateString("zh-CN", sameYear ? { month: "short", day: "numeric" } : day)}`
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
