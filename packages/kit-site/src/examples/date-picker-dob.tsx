"use client"

import * as React from "react"
import { CalendarIcon } from "lucide-react"

import { Button, useKitLocale } from "@prismshadow/penguin-kit"
import { Calendar } from "@prismshadow/penguin-kit"
import { Field, FieldLabel } from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

/** The date in the page's language: "Dec 10, 2026" or 「2026年12月10日」. */
function formatDate(date: Date, locale: string) {
  return date.toLocaleDateString(locale === "zh" ? "zh-CN" : "en-US", { year: "numeric", month: "short", day: "numeric" })
}

export function DatePickerSimple() {
  const locale = useKitLocale()
  const [open, setOpen] = React.useState(false)
  const [date, setDate] = React.useState<Date | undefined>(undefined)

  return (
    <Field className="mx-auto w-44">
      <FieldLabel htmlFor="date">Report date</FieldLabel>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              id="date"
              data-empty={!date}
              className="justify-start font-normal data-[empty=true]:text-muted-foreground"
            />
          }
        >
          <CalendarIcon data-icon="inline-start" />
          {date ? formatDate(date, locale) : "Pick a date"}
        </PopoverTrigger>
        <PopoverContent aria-label="Choose a date" className="w-auto overflow-hidden p-0" align="start">
          <Calendar
            mode="single"
            selected={date}
            defaultMonth={date}
            captionLayout="dropdown"
            onSelect={(date) => {
              setDate(date)
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
    </Field>
  )
}
