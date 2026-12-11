"use client"

import * as React from "react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Field,
  FieldLabel,
  Input,
} from "@prismshadow/penguin-kit"

import { projects, sessionList } from "../blocks/demo-data"

// The docs project, and the sessions demo-data has in it.
const project = projects[2]
const count = sessionList.filter((s) => s.project === project).length

export function PatternDestructiveTypeName() {
  const [typed, setTyped] = React.useState("")
  // The delete button stays off until the name matches; the label above says what to type.
  const matches = typed.trim() === project
  return (
    <AlertDialog onOpenChange={(open) => !open && setTyped("")}>
      <AlertDialogTrigger render={<Button variant="outline">Delete project</Button>} />
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{`Delete the project “${project}”?`}</AlertDialogTitle>
          <AlertDialogDescription>{`Its ${count} sessions, their messages and every checkpoint will be deleted. This can’t be undone.`}</AlertDialogDescription>
        </AlertDialogHeader>
        <Field>
          <FieldLabel htmlFor="confirm-name" className="font-normal">
            Type <code className="font-mono">{project}</code> to confirm
          </FieldLabel>
          <Input id="confirm-name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline">Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={!matches}>
            Delete project
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
