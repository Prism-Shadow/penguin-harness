"use client"

import * as React from "react"
import { KeyRoundIcon, WifiOffIcon, XIcon } from "lucide-react"

import { AlertAction, AlertBanner, AlertDescription, Button, usePresence } from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

export default function AlertBannerDemo() {
  const [open, setOpen] = React.useState(true)
  // Dismissed, the banner fades out and closes on its height, so the page below glides up. The
  // wrapper closes, not the banner, whose padding and rule would stop it short of 0.
  const banner = React.useRef<HTMLDivElement>(null)
  const shown = usePresence(banner, open, { height: true })
  return (
    <div className="bg-background w-full max-w-2xl overflow-hidden rounded-xl border">
      {shown ? (
        <div ref={banner}>
          <AlertBanner variant="warning">
            <KeyRoundIcon />
            <AlertDescription>You are still signed in with the password your admin set.</AlertDescription>
            <AlertAction className="flex items-center gap-1">
              <Button size="sm" variant="outline">
                Change it now
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={() => setOpen(false)}>
                <XIcon />
              </Button>
            </AlertAction>
          </AlertBanner>
        </div>
      ) : null}
      <AlertBanner variant="destructive">
        <WifiOffIcon />
        <AlertDescription>
          Lost the connection to <span className="whitespace-nowrap">{machines.gpuRunner.name}</span>. Last seen 2
          days ago.
        </AlertDescription>
        <AlertAction>
          <Button size="sm" variant="outline">
            Reconnect
          </Button>
        </AlertAction>
      </AlertBanner>
      <div className="text-muted-foreground flex h-40 items-center justify-center text-sm">Page content</div>
    </div>
  )
}
