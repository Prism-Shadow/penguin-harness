"use client"

import * as React from "react"
import { CalendarIcon } from "lucide-react"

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

/** The date in the page's language: "Dec 10, 2026" or 「2026 年 12 月 10 日」. */
function formatDate(date: Date, locale: string) {
  if (locale === "zh") return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })
}

export function DatePickerSimple() {
  const locale = useKitLocale()
  const [date, setDate] = React.useState<Date>()

  return (
    <Field className="mx-auto w-44">
      <FieldLabel htmlFor="date-picker-simple">Date</FieldLabel>
      <Popover>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              id="date-picker-simple"
              data-empty={!date}
              className="justify-start font-normal data-[empty=true]:text-muted-foreground"
            />
          }
        >
          <CalendarIcon data-icon="inline-start" />
          {date ? formatDate(date, locale) : <span>Pick a date</span>}
        </PopoverTrigger>
        <PopoverContent aria-label="Choose a date" className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={date}
            onSelect={setDate}
            defaultMonth={date}
          />
        </PopoverContent>
      </Popover>
    </Field>
  )
}
