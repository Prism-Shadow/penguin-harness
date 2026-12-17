"use client"

import * as React from "react"
import { CalendarIcon } from "lucide-react"

import {
  Button,
  Calendar,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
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
                className="w-36 justify-start text-base/5 font-normal data-[empty=true]:text-muted-foreground md:text-sm"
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
          className="appearance-none [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none"
        />
      </Field>
    </FieldGroup>
  )
}
