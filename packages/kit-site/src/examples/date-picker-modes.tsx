"use client"

import * as React from "react"

import { DatePicker, type DatePickerRange, Field, FieldGroup, FieldLabel } from "@prismshadow/penguin-kit"

export default function DatePickerModes() {
  const [range, setRange] = React.useState<DatePickerRange>({ from: "2026-06-24", to: "2026-06-30" })
  const [time, setTime] = React.useState("09:30")
  const [at, setAt] = React.useState("")
  return (
    <FieldGroup className="w-full max-w-xs">
      <Field>
        <FieldLabel htmlFor="report-range">Report period</FieldLabel>
        <DatePicker id="report-range" mode="range" value={range} onValueChange={setRange} />
      </Field>
      <Field>
        <FieldLabel htmlFor="digest-time">Daily digest at</FieldLabel>
        <DatePicker id="digest-time" mode="time" minuteStep={15} value={time} onValueChange={setTime} />
      </Field>
      <Field>
        <FieldLabel htmlFor="run-at">Run once at</FieldLabel>
        <DatePicker id="run-at" mode="datetime" minuteStep={5} value={at} onValueChange={setAt} placeholder="Pick a moment" />
      </Field>
    </FieldGroup>
  )
}
