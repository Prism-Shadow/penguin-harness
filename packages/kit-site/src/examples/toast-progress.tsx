"use client"

import { Button, toast } from "@prismshadow/penguin-kit"

import { updateDownloadPercent } from "../blocks/demo-data"

export function ToastProgress() {
  function download() {
    // No amount yet: a spinner until the first reading arrives.
    const id = toast.progress("Downloading PenguinHarness 0.2.20", { description: "Connecting…" })
    // It picks up where the status page has it.
    let done = updateDownloadPercent
    const timer = window.setInterval(() => {
      toast.progress("Downloading PenguinHarness 0.2.20", {
        id,
        progress: done,
        description: `${done}%`,
      })
      if (done === 100) {
        window.clearInterval(timer)
        toast.success("PenguinHarness 0.2.20 is ready", { id, description: "Restart to update from 0.2.19." })
      }
      done = Math.min(100, done + 4)
    }, 400)
  }

  return (
    <Button variant="outline" onClick={download}>
      Download update
    </Button>
  )
}
