import * as React from "react"

import { Separator } from "@prismshadow/penguin-kit"

import { machines, runningSessions, todayCost, usd } from "../blocks/demo-data"

const offline = Object.values(machines).filter((m) => !m.online).length

const facts = [
  { name: "Chats", note: `${runningSessions.length} running` },
  { name: "Machines", note: `${offline} offline` },
  { name: "Usage", note: `${usd(todayCost)} today` },
]

export function SeparatorMenu() {
  return (
    <div className="flex items-center gap-2 text-sm md:gap-4">
      {facts.map((fact, i) => (
        <React.Fragment key={fact.name}>
          {i > 0 ? <Separator orientation="vertical" /> : null}
          <div className="flex flex-col gap-1">
            <span className="font-medium">{fact.name}</span>
            <span className="text-xs text-muted-foreground">{fact.note}</span>
          </div>
        </React.Fragment>
      ))}
    </div>
  )
}
