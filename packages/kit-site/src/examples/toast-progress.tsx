"use client"

import { Button, toast } from "@prismshadow/penguin-kit"

export function ToastProgress() {
  function upload() {
    const total = 120
    // No amount yet: a spinner until the first reading arrives.
    const id = toast.progress("Uploading the workspace", { description: "Counting files…" })
    let done = 0
    const timer = window.setInterval(() => {
      done = Math.min(total, done + 9)
      toast.progress("Uploading the workspace", {
        id,
        progress: (done / total) * 100,
        description: `${done} of ${total} files`,
      })
      if (done === total) {
        window.clearInterval(timer)
        toast.success("Workspace uploaded", { id, description: `${total} files to build-box-02` })
      }
    }, 400)
  }

  return (
    <Button variant="outline" onClick={upload}>
      Upload workspace
    </Button>
  )
}
