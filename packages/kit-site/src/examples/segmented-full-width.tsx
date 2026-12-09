"use client"

import * as React from "react"

import { Segmented, SegmentedItem } from "@prismshadow/penguin-kit"

export default function SegmentedFullWidth() {
  const [channel, setChannel] = React.useState("email")
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Segmented value={channel} onValueChange={setChannel} aria-label="Notify by" className="w-full">
        <SegmentedItem value="email">Email</SegmentedItem>
        <SegmentedItem value="slack">Slack</SegmentedItem>
        <SegmentedItem value="webhook">Webhook</SegmentedItem>
        <SegmentedItem value="none" disabled>
          None
        </SegmentedItem>
      </Segmented>
      <p className="text-muted-foreground text-sm">Notifications go to {channel}.</p>
    </div>
  )
}
