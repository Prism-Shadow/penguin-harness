"use client"

import * as React from "react"
import { BotIcon } from "lucide-react"

import { TagInputItem } from "@prismshadow/penguin-kit"

export default function TagInputItems() {
  const [agents, setAgents] = React.useState(["Reviewer", "Release notes writer", "Test fixer"])
  return (
    <div className="flex max-w-sm flex-wrap items-center gap-1">
      {agents.map((agent) => (
        <TagInputItem key={agent} onRemove={() => setAgents(agents.filter((a) => a !== agent))}>
          <BotIcon />
          {agent}
        </TagInputItem>
      ))}
    </div>
  )
}
