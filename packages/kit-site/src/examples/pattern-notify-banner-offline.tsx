"use client"

import * as React from "react"
import { WifiOffIcon } from "lucide-react"

import { AlertAction, AlertBanner, AlertDescription, Button } from "@prismshadow/penguin-kit"

export function PatternNotifyBannerOffline() {
  const [online, setOnline] = React.useState(false)
  const againRef = React.useRef<HTMLButtonElement>(null)
  const retryRef = React.useRef<HTMLButtonElement>(null)
  // The pressed button goes away with the state it belonged to; focus moves to its counterpart.
  const was = React.useRef(online)
  React.useEffect(() => {
    if (was.current !== online && document.activeElement === document.body) (online ? againRef : retryRef).current?.focus()
    was.current = online
  }, [online])
  return (
    <div className="bg-background w-full max-w-lg overflow-hidden rounded-xl border">
      {online ? null : (
        <AlertBanner variant="warning">
          <WifiOffIcon />
          <AlertDescription>You're offline. Messages you send now are queued and sent when you reconnect.</AlertDescription>
          <AlertAction>
            <Button ref={retryRef} size="xs" variant="outline" onClick={() => setOnline(true)}>
              Retry now
            </Button>
          </AlertAction>
        </AlertBanner>
      )}
      <div className="text-muted-foreground flex h-36 flex-col items-center justify-center gap-2 text-sm">
        {online ? "Connected." : "Session transcript"}
        {online ? (
          <Button ref={againRef} size="xs" variant="ghost" onClick={() => setOnline(false)}>
            Go offline again
          </Button>
        ) : null}
      </div>
    </div>
  )
}
