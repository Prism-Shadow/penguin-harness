"use client"

import * as React from "react"
import { CalendarIcon } from "lucide-react"

import {
  Calendar,
  Field,
  FieldDescription,
  FieldLabel,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { today as demoToday } from "../blocks/demo-data"

const weekdays = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
]

function addDays(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

/**
 * A small parser for the phrases people type into a schedule field: "today", "tomorrow",
 * "in 3 days", "in 2 weeks", "next week", "friday", "next monday", or any date the browser can
 * read. Swap in a library such as chrono-node for anything broader.
 */
function parseDate(input: string, now = new Date()): Date | undefined {
  const text = input.trim().toLowerCase()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (!text) return undefined

  // The same phrases in Chinese: 今天, 明天, 后天, 两天后, 3 周后, 下周.
  const zhDays: Record<string, number> = { 今天: 0, 明天: 1, 后天: 2, 下周: 7 }
  if (text in zhDays) return addDays(today, zhDays[text])
  const zh = /^(\d+|[一二两三四五六七八九十])\s*(天|周|个月)后$/.exec(text)
  if (zh) {
    const count = "一二三四五六七八九十".indexOf(zh[1]) + 1 || (zh[1] === "两" ? 2 : Number(zh[1]))
    if (zh[2] === "天") return addDays(today, count)
    if (zh[2] === "周") return addDays(today, count * 7)
    const month = new Date(today)
    month.setMonth(month.getMonth() + count)
    return month
  }
  if (text === "today") return today
  if (text === "tomorrow") return addDays(today, 1)
  if (text === "next week") return addDays(today, 7)

  const relative = /^in (\d+|a|an|one|two|three) (day|week|month)s?$/.exec(text)
  if (relative) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 }
    const count = words[relative[1]] ?? Number(relative[1])
    if (relative[2] === "day") return addDays(today, count)
    if (relative[2] === "week") return addDays(today, count * 7)
    const month = new Date(today)
    month.setMonth(month.getMonth() + count)
    return month
  }

  const weekday = /^(next |this )?(\w+)$/.exec(text)
  if (weekday) {
    const index = weekdays.findIndex((day) => day.startsWith(weekday[2]) && weekday[2].length >= 3)
    if (index !== -1) {
      let days = (index - today.getDay() + 7) % 7 || 7
      if (weekday[1] === "next " && days < 7) days += 7
      return addDays(today, days)
    }
  }

  const parsed = new Date(input)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed
}

/** The date in the page's language: "Jul 2, 2026" or 「2026 年 7 月 2 日」. */
function formatDate(date: Date | undefined, locale: string) {
  if (!date) return ""
  if (locale === "zh") return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })
}

export function DatePickerNaturalLanguage() {
  const locale = useKitLocale()
  const [open, setOpen] = React.useState(false)
  const [value, setValue] = React.useState("In 2 days")
  const [date, setDate] = React.useState<Date | undefined>(() => parseDate(value, demoToday))

  return (
    <Field className="mx-auto max-w-xs">
      <FieldLabel htmlFor="schedule-run">Schedule run</FieldLabel>
      <InputGroup>
        <InputGroupInput
          id="schedule-run"
          value={value}
          placeholder="Tomorrow or next friday"
          onChange={(event) => {
            setValue(event.target.value)
            const next = parseDate(event.target.value, demoToday)
            if (next) setDate(next)
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault()
              setOpen(true)
            }
          }}
        />
        <InputGroupAddon align="inline-start">
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
              render={
                <InputGroupButton
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Pick a date"
                />
              }
            >
              <CalendarIcon />
            </PopoverTrigger>
            <PopoverContent aria-label="Choose a date"
              className="w-auto overflow-hidden p-0"
              align="start"
              sideOffset={8}
            >
              <Calendar
                mode="single"
                selected={date}
                captionLayout="dropdown"
                defaultMonth={date}
                today={demoToday}
                onSelect={(next) => {
                  setDate(next)
                  setValue(formatDate(next, locale))
                  setOpen(false)
                }}
              />
            </PopoverContent>
          </Popover>
        </InputGroupAddon>
      </InputGroup>
      <FieldDescription>
        “Release checklist for 0.3” runs on{locale === "zh" ? null : " "}
        <span className="font-medium whitespace-nowrap text-foreground">{formatDate(date, locale)}</span>
        {locale === "zh" ? "。" : "."}
      </FieldDescription>
    </Field>
  )
}
