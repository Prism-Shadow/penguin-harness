"use client"

import * as React from "react"
import { CalendarIcon } from "lucide-react"

import { Button, useKitLocale } from "@prismshadow/penguin-kit"
import { Calendar } from "@prismshadow/penguin-kit"
import { Field, FieldGroup, FieldLabel } from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

/** The date in the page's language: "Dec 10, 2026" or 「2026年12月10日」. */
function formatDate(date: Date, locale: string) {
  return date.toLocaleDateString(locale === "zh" ? "zh-CN" : "en-US", { year: "numeric", month: "short", day: "numeric" })
}

export function DatePickerTime() {
  const locale = useKitLocale()
  const [open, setOpen] = React.useState(false)
  const [date, setDate] = React.useState<Date | undefined>(undefined)

  return (
    <FieldGroup className="mx-auto max-w-xs flex-row">
      <Field>
        <FieldLabel htmlFor="date-picker-optional">Date</FieldLabel>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <Button
                variant="outline"
                id="date-picker-optional"
                data-empty={!date}
                className="w-36 justify-start font-normal data-[empty=true]:text-muted-foreground"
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
              captionLayout="dropdown"
              defaultMonth={date}
              onSelect={(date) => {
                setDate(date)
                setOpen(false)
              }}
            />
          </PopoverContent>
        </Popover>
      </Field>
      <Field className="w-32">
        <FieldLabel htmlFor="time-picker-optional">Time</FieldLabel>
        <Input
          type="time"
          id="time-picker-optional"
          step="1"
          defaultValue="10:30:00"
          className="appearance-none bg-background [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none"
        />
      </Field>
    </FieldGroup>
  )
}
