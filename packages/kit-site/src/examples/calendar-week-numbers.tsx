"use client"

import * as React from "react"

import { Calendar, Card } from "@prismshadow/penguin-kit"

export function CalendarWeekNumbers() {
  const [date, setDate] = React.useState<Date | undefined>(
    new Date(new Date().getFullYear(), 0, 12)
  )

  return (
    <Card flush className="mx-auto w-fit">
      <Calendar
        mode="single"
        defaultMonth={date}
        selected={date}
        onSelect={setDate}
        showWeekNumber
      />
    </Card>
  )
}
