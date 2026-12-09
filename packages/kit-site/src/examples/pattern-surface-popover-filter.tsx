"use client"

import * as React from "react"
import { ListFilterIcon } from "lucide-react"

import {
  Badge,
  Button,
  Checkbox,
  Field,
  FieldGroup,
  FieldLabel,
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

const statuses = [
  { id: "running", label: "Running" },
  { id: "waiting", label: "Waiting for approval" },
  { id: "failed", label: "Failed" },
]

export function PatternSurfacePopoverFilter() {
  const [shown, setShown] = React.useState<string[]>(["running", "waiting"])
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>
        <ListFilterIcon />
        Status
        <Badge variant="secondary">{shown.length}</Badge>
      </PopoverTrigger>
      <PopoverContent className="w-60" align="start">
        <PopoverHeader>
          <PopoverTitle>Show sessions that are</PopoverTitle>
        </PopoverHeader>
        <FieldGroup className="gap-3">
          {statuses.map((s) => (
            <Field key={s.id} orientation="horizontal">
              <Checkbox
                id={`surface-filter-${s.id}`}
                checked={shown.includes(s.id)}
                onCheckedChange={(on) => setShown((list) => (on ? [...list, s.id] : list.filter((x) => x !== s.id)))}
              />
              <FieldLabel htmlFor={`surface-filter-${s.id}`}>{s.label}</FieldLabel>
            </Field>
          ))}
        </FieldGroup>
      </PopoverContent>
    </Popover>
  )
}
