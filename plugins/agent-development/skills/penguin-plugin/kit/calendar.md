# Calendar

Picks a date or a range from a month grid.

Import from `@prismshadow/penguin-kit`: `Calendar`, `CalendarDayButton`, `calendarDayLabel`.

## Props

- **Calendar** `buttonVariant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`
- **CalendarDayButton** `locale?: Partial<DayPickerLocale>`

## Usage

```tsx
import { Calendar } from "@prismshadow/penguin-kit"
```

```tsx
export function CalendarDemo() {
  const [date, setDate] = React.useState<Date | undefined>(new Date())

  return (
    <Calendar
      mode="single"
      selected={date}
      onSelect={setDate}
      className="rounded-lg border"
    />
  )
}
```

See the [React DayPicker](https://react-day-picker.js.org) documentation for more information.

## A whole example

```tsx
import * as React from "react"

import { Calendar } from "@prismshadow/penguin-kit"

export default function CalendarDemo() {
  const [date, setDate] = React.useState<Date | undefined>(new Date())

  return (
    <Calendar
      mode="single"
      selected={date}
      onSelect={setDate}
      className="rounded-lg border"
      captionLayout="dropdown"
    />
  )
}
```
