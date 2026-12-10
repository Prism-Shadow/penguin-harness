"use client"

import { Button } from "@prismshadow/penguin-kit"
import { toast } from "@prismshadow/penguin-kit"

export function ToastPromise() {
  function showToast() {
    toast.promise(
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 2000)
      }),
      {
        loading: "Starting the session on build-box-02…",
        success: "Session started.",
        error: "Couldn’t start the session.",
      }
    )
  }

  return (
    <Button variant="outline" onClick={showToast}>
      Start session
    </Button>
  )
}
