"use client"

import { Calendar } from "@prismshadow/penguin-kit"

export function CalendarCaption() {
  return (
    <Calendar
      mode="single"
      captionLayout="dropdown"
      className="rounded-lg border"
    />
  )
}
