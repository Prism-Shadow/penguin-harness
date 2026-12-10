"use client"

import { Button } from "@prismshadow/penguin-kit"
import { toast } from "@prismshadow/penguin-kit"

export function ToastTypes() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        onClick={() => toast.add({ description: "Session archived." })}
      >
        Default
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.add({
            type: "success",
            description: "Run finished: 42 passed.",
          })
        }
      >
        Success
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.add({
            type: "info",
            description: "build-box-02 is back online.",
          })
        }
      >
        Info
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.add({
            type: "warning",
            description: "80% of this week’s budget is used.",
          })
        }
      >
        Warning
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.add({
            type: "error",
            description: "Couldn’t start the session: gpu-runner is offline.",
            priority: "high",
          })
        }
      >
        Error
      </Button>
    </div>
  )
}
