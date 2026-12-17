"use client"

import * as React from "react"
import { faIR, getDateLib } from "react-day-picker/persian"

import { Calendar } from "@prismshadow/penguin-kit"

// The kit's Calendar is react-day-picker underneath, so a Solar Hijri (Jalali) calendar is the
// same component with the Persian date library, locale, direction and numerals passed in.
const jalali = getDateLib({ locale: faIR, numerals: "arabext" })

export default function CalendarHijri() {
  const [date, setDate] = React.useState<Date | undefined>(new Date(2025, 5, 12))

  return (
    <Calendar
      mode="single"
      dateLib={jalali}
      locale={faIR}
      dir="rtl"
      numerals="arabext"
      formatters={{
        formatWeekdayName: (day) => jalali.format(day, "ccccc"),
      }}
      defaultMonth={date}
      selected={date}
      onSelect={setDate}
      className="rounded-lg border"
    />
  )
}
