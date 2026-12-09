"use client"

import { ListFilterIcon } from "lucide-react"

import {
  Button,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldGroup,
  FieldLabel,
} from "@prismshadow/penguin-kit"

const statuses = [
  { id: "running", label: "Running" },
  { id: "waiting", label: "Waiting for approval" },
  { id: "failed", label: "Failed" },
]

export function PatternSurfaceDialogFilter() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        <ListFilterIcon />
        Status
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Filter sessions</DialogTitle>
        </DialogHeader>
        <FieldGroup className="gap-3">
          {statuses.map((s) => (
            <Field key={s.id} orientation="horizontal">
              <Checkbox id={`surface-dialog-filter-${s.id}`} defaultChecked={s.id !== "failed"} />
              <FieldLabel htmlFor={`surface-dialog-filter-${s.id}`}>{s.label}</FieldLabel>
            </Field>
          ))}
        </FieldGroup>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <DialogClose render={<Button />}>Apply</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
