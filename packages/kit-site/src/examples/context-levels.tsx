"use client"

import {
  Context,
  ContextContent,
  ContextContentHeader,
  ContextTrigger,
} from "@prismshadow/penguin-kit"

import { contextWindowK } from "../blocks/demo-data"

const readings = [
  { label: "Not measured", used: undefined },
  { label: "Under 80%", used: 52_000 },
  { label: "Past 80%", used: 171_000 },
  { label: "Past 95%", used: 194_500 },
]

export function ContextLevels() {
  return (
    <div className="grid grid-cols-2 items-center gap-4 sm:grid-cols-4">
      {readings.map((reading) => (
        <div key={reading.label} className="flex flex-col items-center gap-1">
          <Context usedTokens={reading.used} maxTokens={contextWindowK * 1000}>
            <ContextTrigger />
            <ContextContent>
              <ContextContentHeader />
            </ContextContent>
          </Context>
          <span className="text-muted-foreground text-xs">{reading.label}</span>
        </div>
      ))}
    </div>
  )
}
