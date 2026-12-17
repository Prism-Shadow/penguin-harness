"use client"

import * as React from "react"

import { Segmented, SegmentedItem } from "@prismshadow/penguin-kit"

import { person } from "../blocks/demo-data"

const outcome: Record<string, string> = {
  desktop: "Shown as a desktop notification",
  email: `Sent to ${person.email}`,
  telegram: "Sent to the Telegram chat you connected",
  none: "You won’t hear when a run ends.",
}

export default function SegmentedFullWidth() {
  const [channel, setChannel] = React.useState("email")
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Segmented value={channel} onValueChange={setChannel} aria-label="Notify by" className="w-full">
        <SegmentedItem value="desktop">Desktop</SegmentedItem>
        <SegmentedItem value="email">Email</SegmentedItem>
        <SegmentedItem value="telegram">Telegram</SegmentedItem>
        <SegmentedItem value="none" disabled>
          None
        </SegmentedItem>
      </Segmented>
      <p className="text-muted-foreground text-sm">{outcome[channel]}</p>
    </div>
  )
}
