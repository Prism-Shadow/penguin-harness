"use client"

import {
  ContextUsage,
  ContextUsageContent,
  ContextUsageHeader,
  ContextUsageTrigger,
} from "@prismshadow/penguin-kit"

const readings = [
  { label: "Not measured", used: undefined },
  { label: "Calm", used: 52_000 },
  { label: "Past 80%", used: 171_000 },
  { label: "Past 95%", used: 194_500 },
]

export function ContextUsageLevels() {
  return (
    <div className="flex flex-wrap items-center gap-4">
      {readings.map((reading) => (
        <div key={reading.label} className="flex flex-col items-center gap-1">
          <ContextUsage used={reading.used} max={200_000}>
            <ContextUsageTrigger />
            <ContextUsageContent>
              <ContextUsageHeader />
            </ContextUsageContent>
          </ContextUsage>
          <span className="text-muted-foreground text-xs">{reading.label}</span>
        </div>
      ))}
    </div>
  )
}
