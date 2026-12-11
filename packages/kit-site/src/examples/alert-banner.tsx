"use client"

import * as React from "react"
import { KeyRoundIcon, WifiOffIcon, XIcon } from "lucide-react"

import { AlertAction, AlertBanner, AlertDescription, Button } from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

export default function AlertBannerDemo() {
  const [open, setOpen] = React.useState(true)
  return (
    <div className="bg-background w-full max-w-2xl overflow-hidden rounded-xl border">
      {open ? (
        <AlertBanner variant="warning">
          <KeyRoundIcon />
          <AlertDescription>You are still signed in with the password your admin set.</AlertDescription>
          <AlertAction className="flex items-center gap-1">
            <Button size="xs" variant="outline">
              Change it now
            </Button>
            <Button size="icon-xs" variant="ghost" aria-label="Dismiss" onClick={() => setOpen(false)}>
              <XIcon />
            </Button>
          </AlertAction>
        </AlertBanner>
      ) : null}
      <AlertBanner variant="destructive">
        <WifiOffIcon />
        <AlertDescription>
          Lost the connection to <span className="whitespace-nowrap">{machines.gpuRunner.name}</span>. Last seen 2
          days ago.
        </AlertDescription>
        <AlertAction>
          <Button size="xs" variant="outline">
            Reconnect
          </Button>
        </AlertAction>
      </AlertBanner>
      <div className="text-muted-foreground flex h-40 items-center justify-center text-sm">Page content</div>
    </div>
  )
}
