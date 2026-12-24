# Date Picker

Picks a date, a range or a time in a field that opens a calendar.

Import from `@prismshadow/penguin-kit`: `DatePicker`.

## Props

- **DatePicker** `id?: string`, `name?: string`, `placeholder?: string`, `disabled?: boolean`, `required?: boolean`, `clearable?: boolean`, `min?: string`, `max?: string`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`, `align?: "center" | "end" | "start"`, `size?: "default" | "sm"`, `aria-invalid?: "false" | "true" | boolean`, `mode?: "single"`, `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `minuteStep?: number`, `hourCycle?: "h12" | "h23"`

## Usage

```tsx title="components/example-date-picker.tsx"
"use client"

import * as React from "react"
import { CalendarIcon } from "lucide-react"

import { cn } from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"
import { Calendar } from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

export function DatePickerDemo() {
  const [date, setDate] = React.useState<Date>()

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            data-empty={!date}
            className="justify-start text-left font-normal data-[empty=true]:text-muted-foreground"
          />
        }
      >
        <CalendarIcon />
        {date ? date.toLocaleDateString(undefined, { dateStyle: "medium" }) : <span>Pick a date</span>}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0">
        <Calendar mode="single" selected={date} onSelect={setDate} />
      </PopoverContent>
    </Popover>
  )
}
```

See the [React DayPicker](https://react-day-picker.js.org) documentation for more information.

## Composition

Build a date picker from `Popover` and `Calendar`, or use the ready-made `DatePicker` field.

```text
Popover
├── PopoverTrigger
└── PopoverContent
    └── Calendar
```

When the popover opens, focus goes to the selected day, or today. Pass `initialFocus={false}` to `PopoverContent` to leave it on the trigger. Give `PopoverContent` an `aria-label` such as “Choose a date”, since it has no visible title.

## A whole example

```tsx
import * as React from "react"
import { CalendarIcon } from "lucide-react"

import {
  Button,
  Calendar,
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
            className="w-[212px] justify-start text-left font-normal data-[empty=true]:text-muted-foreground"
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
  )
}
```
