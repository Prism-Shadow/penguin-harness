"use client"

import * as React from "react"

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  toast,
} from "@prismshadow/penguin-kit"

const error = {
  title: "Couldn’t sync the workspace",
  description:
    "The server closed the connection while uploading session-2026-12-09.jsonl (14.2 MB). Your local changes are kept; the next sync retries from the last saved checkpoint.",
}

export function ToastDetails() {
  const [open, setOpen] = React.useState(false)
  // The toast's action opens the dialog and the toast closes with it, so there is no
  // trigger to return focus to: send it back to the button that raised the toast.
  const triggerRef = React.useRef<HTMLButtonElement>(null)

  function showToast() {
    const id = toast.add({
      type: "error",
      title: error.title,
      description: error.description,
      actionProps: {
        children: "Details",
        onClick() {
          toast.close(id)
          setOpen(true)
        },
      },
    })
  }

  return (
    <>
      <Button ref={triggerRef} variant="outline" onClick={showToast}>
        Show an error
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent finalFocus={triggerRef}>
          <DialogHeader>
            <DialogTitle>{error.title}</DialogTitle>
            <DialogDescription>{error.description}</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </>
  )
}
