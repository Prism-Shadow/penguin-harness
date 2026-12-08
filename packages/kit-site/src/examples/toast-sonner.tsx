"use client"

import { Button, toast } from "@prismshadow/penguin-kit"

export function ToastSonner() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        onClick={() =>
          toast("Message archived", {
            description: "You can find it under Archive.",
            duration: 8000,
            action: { label: "Undo", onClick: () => toast.success("Message restored") },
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
        Promise without error
      </Button>
    </div>
  )
}
