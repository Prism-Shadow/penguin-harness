"use client"

import { Button, toast } from "@prismshadow/penguin-kit"

export function PatternNotifyToastOffline() {
  return (
    <Button variant="outline" onClick={() => toast.warning("You're offline")}>
      Lose the connection
    </Button>
  )
}
