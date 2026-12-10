"use client"

import { Button } from "@prismshadow/penguin-kit"
import { toast } from "@prismshadow/penguin-kit"

export function ToastDemo() {
  function showToast() {
    const id = toast.add({
      title: "Archived “Audit theme-pack importer”",
      actionProps: {
        children: "Undo",
        onClick() {
          toast.close(id)
        },
      },
    })
  }

  return (
    <Button variant="outline" onClick={showToast}>
      Show toast
    </Button>
  )
}
