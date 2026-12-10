"use client"

import { Button } from "@prismshadow/penguin-kit"
import { toast } from "@prismshadow/penguin-kit"

import { weeklyBudgetPercent } from "../blocks/demo-data"

export function ToastTypes() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        onClick={() => toast.add({ title: "Session archived." })}
      >
        Default
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.add({
            type: "success",
            title: "Finished “Draft release notes for 0.3”.",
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
            title: "build-box-02 is back online.",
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
            title: `${weeklyBudgetPercent}% of this week’s budget is used.`,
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
            title: "Couldn’t start the session: gpu-runner is offline.",
            priority: "high",
          })
        }
      >
        Error
      </Button>
    </div>
  )
}
