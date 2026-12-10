"use client"

import * as React from "react"
import { ChevronDownIcon } from "lucide-react"

import { Button, useKitLocale } from "@prismshadow/penguin-kit"
import { Calendar } from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

/** The date in the page's language: "Dec 10, 2026" or 「2026年12月10日」. */
function formatDate(date: Date, locale: string) {
  return date.toLocaleDateString(locale === "zh" ? "zh-CN" : "en-US", { year: "numeric", month: "short", day: "numeric" })
}

export function DatePickerDemo() {
  const locale = useKitLocale()
  const [date, setDate] = React.useState<Date>()

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant={"outline"}
            data-empty={!date}
            className="w-[212px] justify-between text-left font-normal data-[empty=true]:text-muted-foreground"
          />
        }
      >
        {date ? formatDate(date, locale) : <span>Pick a date</span>}
        <ChevronDownIcon data-icon="inline-end" />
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
  )
}
