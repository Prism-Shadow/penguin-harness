"use client"

import * as React from "react"
import { addDays } from "date-fns"
import { type DateRange } from "react-day-picker"

import { Calendar, CalendarDayButton, calendarDayLabel, useKitLocale } from "@prismshadow/penguin-kit"
import { Card, CardContent } from "@prismshadow/penguin-kit"

import { dailyTokensK, monthCost, today } from "../blocks/demo-data"

// What the agents spent each day in June: the month's cost by that day's share of its tokens.
const monthTokens = dailyTokensK.reduce((a, d) => a + d.input + d.output, 0)
const cost = (date: Date) => {
  if (date.getFullYear() !== today.getFullYear() || date.getMonth() !== today.getMonth()) return undefined
  const day = dailyTokensK[date.getDate() - 1]
  return day && `$${Math.round((monthCost * (day.input + day.output)) / monthTokens)}`
}

export function CalendarCustomDays() {
  const locale = useKitLocale()
  const [range, setRange] = React.useState<DateRange | undefined>({
    from: addDays(today, -10),
    to: today,
  })

  return (
    <Card className="mx-auto w-fit p-0">
      <CardContent className="p-0">
        <Calendar
          mode="range"
          defaultMonth={today}
          today={today}
          selected={range}
          onSelect={setRange}
          numberOfMonths={1}
          captionLayout="dropdown"
          className="[--cell-size:--spacing(10)] md:[--cell-size:--spacing(12)]"
          labels={{
            // The cost is part of each day's name, so screen readers hear it too.
            labelDayButton: (date, modifiers) =>
              calendarDayLabel(locale, date, modifiers, cost(date)),
          }}
          components={{
            DayButton: ({ children, modifiers, day, ...props }) => {
              const dayCost = cost(day.date)
              return (
                <CalendarDayButton day={day} modifiers={modifiers} {...props}>
                  {children}
                  {!modifiers.outside && dayCost && <> <span>{dayCost}</span></>}
                </CalendarDayButton>
              )
            },
          }}
        />
      </CardContent>
    </Card>
  )
}
