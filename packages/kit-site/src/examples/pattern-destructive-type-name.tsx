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

const workspace = "penguin"

export function PatternDestructiveTypeName() {
  const [typed, setTyped] = React.useState("")
  // The delete button stays off until the name matches; the label above says what to type.
  const matches = typed.trim() === workspace
  return (
    <AlertDialog onOpenChange={(open) => !open && setTyped("")}>
      <AlertDialogTrigger render={<Button variant="outline">Delete workspace</Button>} />
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{`Delete the workspace “${workspace}”?`}</AlertDialogTitle>
          <AlertDialogDescription>Its 12 sessions, 640 messages and every checkpoint will be deleted. This can’t be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <Field>
          <FieldLabel htmlFor="confirm-name" className="font-normal">
            Type <code className="font-mono">{workspace}</code> to confirm
          </FieldLabel>
          <Input id="confirm-name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline">Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={!matches}>
            Delete workspace
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
