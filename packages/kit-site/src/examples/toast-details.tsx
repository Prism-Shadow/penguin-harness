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
  title: "Couldn’t connect to gpu-runner",
  description:
    "The connection to gpu-runner (10.0.4.31) timed out. It was last seen 2 days ago; sessions can’t start on it until it is back online.",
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
