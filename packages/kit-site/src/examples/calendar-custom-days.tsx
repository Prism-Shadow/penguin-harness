"use client"

import * as React from "react"
import { addDays } from "date-fns"
import { type DateRange } from "react-day-picker"

import { Calendar, CalendarDayButton } from "@prismshadow/penguin-kit"
import { Card, CardContent } from "@prismshadow/penguin-kit"

// What the agents spent that day: little at the weekend, more on weekdays.
const cost = (date: Date) =>
  date.getDay() === 0 || date.getDay() === 6
    ? "$1"
    : `$${3 + (date.getDate() % 5)}`

export function CalendarCustomDays() {
  const [range, setRange] = React.useState<DateRange | undefined>({
    from: new Date(new Date().getFullYear(), 11, 8),
    to: addDays(new Date(new Date().getFullYear(), 11, 8), 10),
  })

  return (
    <Card className="mx-auto w-fit p-0">
      <CardContent className="p-0">
        <Calendar
          mode="range"
          defaultMonth={range?.from}
          selected={range}
          onSelect={setRange}
          numberOfMonths={1}
          captionLayout="dropdown"
          className="[--cell-size:--spacing(10)] md:[--cell-size:--spacing(12)]"
          labels={{
            // The cost is part of each day's name, right after the day number, so the name
            // contains the visible "1 $4" and screen readers hear the cost too.
            labelDayButton: (date, modifiers) =>
              `${modifiers.today ? "Today, " : ""}${date.toLocaleDateString(
                "en-US",
                { weekday: "long", month: "long", day: "numeric" }
              )}, ${cost(date)}${modifiers.selected ? ", selected" : ""}`,
          }}
          formatters={{
            formatMonthDropdown: (date) => {
              return date.toLocaleString("default", { month: "long" })
            },
          }}
          components={{
            DayButton: ({ children, modifiers, day, ...props }) => {
              return (
                <CalendarDayButton day={day} modifiers={modifiers} {...props}>
                  {children}
                  {!modifiers.outside && <> <span>{cost(day.date)}</span></>}
                </CalendarDayButton>
              )
            },
          }}
        />
      </CardContent>
    </Card>
  )
}
