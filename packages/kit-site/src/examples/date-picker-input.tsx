"use client"

import * as React from "react"
import { CalendarIcon } from "lucide-react"

import { Calendar, useKitLocale } from "@prismshadow/penguin-kit"
import { Field, FieldLabel } from "@prismshadow/penguin-kit"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

import { today } from "../blocks/demo-data"

/** The date in the page's language: "Jun 30, 2026" or 「2026年6月30日」. */
function formatDate(date: Date | undefined, locale: string) {
  if (!date) {
    return ""
  }

  return date.toLocaleDateString(locale === "zh" ? "zh-CN" : "en-US", { year: "numeric", month: "short", day: "numeric" })
}

/** Reads what was typed: "Jun 30, 2026", 2026-06-30, or 「2026年6月30日」. */
function parseDate(text: string) {
  const zh = /^\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*$/.exec(text)
  return zh ? new Date(Number(zh[1]), Number(zh[2]) - 1, Number(zh[3])) : new Date(text)
}

function isValidDate(date: Date | undefined) {
  if (!date) {
    return false
  }
  return !isNaN(date.getTime())
}

export function DatePickerInput() {
  const locale = useKitLocale()
  const [open, setOpen] = React.useState(false)
  const [date, setDate] = React.useState<Date | undefined>(
    () => new Date(today)
  )
  const [month, setMonth] = React.useState<Date | undefined>(date)
  const [value, setValue] = React.useState(formatDate(date, locale))

  return (
    <Field className="mx-auto w-48">
      <FieldLabel htmlFor="date-required">Start date</FieldLabel>
      <InputGroup>
        <InputGroupInput
          id="date-required"
          value={value}
          placeholder={formatDate(today, locale)}
          onChange={(e) => {
            const date = parseDate(e.target.value)
            setValue(e.target.value)
            if (isValidDate(date)) {
              setDate(date)
              setMonth(date)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault()
              setOpen(true)
            }
          }}
        />
        <InputGroupAddon align="inline-start">
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
              render={
                <InputGroupButton
                  id="date-picker"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Pick a date"
                />
              }
            >
              <CalendarIcon />
              <span className="sr-only">Pick a date</span>
            </PopoverTrigger>
            <PopoverContent aria-label="Choose a date"
              className="w-auto overflow-hidden p-0"
              align="start"
              alignOffset={-8}
              sideOffset={10}
            >
              <Calendar
                mode="single"
                selected={date}
                month={month}
                today={today}
                onMonthChange={setMonth}
                onSelect={(date) => {
                  setDate(date)
                  setValue(formatDate(date, locale))
                  setOpen(false)
                }}
              />
            </PopoverContent>
          </Popover>
        </InputGroupAddon>
      </InputGroup>
    </Field>
  )
}
