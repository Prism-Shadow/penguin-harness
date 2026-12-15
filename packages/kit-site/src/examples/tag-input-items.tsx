"use client"

import * as React from "react"

import { AgentAvatar, TagInputItem } from "@prismshadow/penguin-kit"

// An Agent is its mascot: each chip leads with the Agent's own AgentAvatar at the chip's icon size.
const initial = [
  { id: "agent_coder", name: "Coder" },
  { id: "agent_reviewer", name: "Reviewer" },
  { id: "agent_planner", name: "Planner" },
]

export default function TagInputItems() {
  const [agents, setAgents] = React.useState(initial)
  return (
    <div className="flex max-w-sm flex-wrap items-center gap-1">
      {agents.map((agent) => (
        <TagInputItem key={agent.id} onRemove={() => setAgents(agents.filter((a) => a.id !== agent.id))}>
          <AgentAvatar id={agent.id} size={14} />
          {agent.name}
        </TagInputItem>
      ))}
    </div>
  )
}
