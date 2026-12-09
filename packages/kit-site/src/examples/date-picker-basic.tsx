"use client"

import * as React from "react"
import { format } from "date-fns"

import { Button } from "@prismshadow/penguin-kit"
import { Calendar } from "@prismshadow/penguin-kit"
import { Field, FieldLabel } from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

export function DatePickerSimple() {
  const [date, setDate] = React.useState<Date>()

  return (
    <Field className="mx-auto w-44">
      <FieldLabel htmlFor="date-picker-simple">Date</FieldLabel>
      <Popover>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              id="date-picker-simple"
              className="justify-start font-normal"
            />
          }
        >
          {date ? format(date, "MMM d, yyyy") : <span>Pick a date</span>}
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
    </Field>
  )
}
