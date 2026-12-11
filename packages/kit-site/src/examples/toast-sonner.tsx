"use client"

import { Button, toast } from "@prismshadow/penguin-kit"

export function ToastSonner() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        onClick={() =>
          toast("Session archived", {
            description: "You can find it under Archived sessions.",
            duration: 8000,
            action: { label: "Undo", onClick: () => toast.success("Session restored") },
          })
        }
      >
        With action
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.promise(
            new Promise((_, reject) => window.setTimeout(() => reject(new Error("offline")), 1500)),
            { loading: "Syncing…", success: "Synced" }
          )
        }
      >
        Promise with no error text
      </Button>
    </div>
  )
}
