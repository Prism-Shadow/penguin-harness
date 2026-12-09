"use client"

import * as React from "react"
import { RotateCwIcon } from "lucide-react"
import { Button, QRCode, QRCodeOverlay, Spinner } from "@prismshadow/penguin-kit"

export function QRCodeExpired() {
  const [state, setState] = React.useState<"expired" | "loading" | "active">("expired")
  const refresh = () => {
    setState("loading")
    setTimeout(() => setState("active"), 1200)
  }
  return (
    <QRCode value={`https://penguin.ooo/pair?code=${state === "active" ? "8D1E-4F60" : "7F3A-9C2B"}`}>
      {state === "expired" && (
        <QRCodeOverlay>
          <p>This code expired.</p>
          <Button size="sm" variant="outline" onClick={refresh}>
            <RotateCwIcon />
            Refresh
          </Button>
        </QRCodeOverlay>
      )}
      {state === "loading" && (
        <QRCodeOverlay>
          <Spinner />
        </QRCodeOverlay>
      )}
    </QRCode>
  )
}
