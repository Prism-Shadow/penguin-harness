"use client"

import * as React from "react"
import { DownloadIcon } from "lucide-react"

import {
  Button,
  DatePicker,
  type DatePickerRange,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

const groupings = [
  { label: "By model", value: "model" },
  { label: "By agent", value: "agent" },
]

// A filter bar above a table or a chart: every control is the small size, so they share a height.
export default function DatePickerToolbar() {
  const [range, setRange] = React.useState<DatePickerRange>({ from: "2026-07-01", to: "2026-07-07" })
  return (
    <div className="flex w-full max-w-xl flex-wrap items-center gap-2">
      <DatePicker
        mode="range"
        size="sm"
        aria-label="Dates"
        value={range}
        onValueChange={setRange}
        clearable={false}
        className="w-auto"
      />
      <Select items={groupings} defaultValue="model">
        <SelectTrigger size="sm" aria-label="Group">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {groupings.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant="outline" size="sm" className="ms-auto">
        <DownloadIcon data-icon="inline-start" />
        Export
      </Button>
    </div>
  )
}
