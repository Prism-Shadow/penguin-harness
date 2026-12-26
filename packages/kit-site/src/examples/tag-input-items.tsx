"use client"

import * as React from "react"

import { AgentAvatar, MotionItem, MotionList, TagInputItem } from "@prismshadow/penguin-kit"

// An Agent is its mascot: each chip leads with the Agent's own AgentAvatar at the chip's icon size.
const initial = [
  { id: "agent_coder", name: "Coder" },
  { id: "agent_reviewer", name: "Reviewer" },
  { id: "agent_planner", name: "Planner" },
]

export default function TagInputItems() {
  const [agents, setAgents] = React.useState(initial)
  return (
    // A removed chip fades out while the ones after it slide into its place.
    <div className="relative flex max-w-sm flex-wrap items-center gap-1">
      <MotionList>
        {agents.map((agent) => (
          <MotionItem
            key={agent.id}
            render={
              <TagInputItem onRemove={() => setAgents((all) => all.filter((a) => a.id !== agent.id))}>
                <AgentAvatar id={agent.id} size={14} />
                {agent.name}
              </TagInputItem>
            }
          />
        ))}
      </MotionList>
    </div>
  )
}
