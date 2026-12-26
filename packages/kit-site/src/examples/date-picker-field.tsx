"use client"

import * as React from "react"

import { DatePicker, Field, FieldLabel } from "@prismshadow/penguin-kit"

export default function DatePickerField() {
  const [date, setDate] = React.useState("2026-07-03")
  return (
    <Field className="w-56">
      <FieldLabel htmlFor="due-date">Due date</FieldLabel>
      <DatePicker id="due-date" value={date} onValueChange={setDate} min="2026-06-30" />
    </Field>
  )
}
