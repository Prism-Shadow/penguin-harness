import { AgentAvatar, AvatarBadge } from "@prismshadow/penguin-kit"

import { activeSessions } from "../blocks/demo-data"

const agents = [
  { id: "agent_coder", model: "opus" },
  { id: "agent_reviewer", model: "sonnet" },
  { id: "agent_planner", model: "haiku" },
]

export function AvatarAgent() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        {agents.map(({ id, model }) => (
          <AgentAvatar key={id} id={id}>
            {activeSessions.some((s) => s.model === model) && <AvatarBadge className="bg-success" />}
          </AgentAvatar>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <AgentAvatar id="agent_reviewer" size="sm" />
        <AgentAvatar id="agent_reviewer" />
        <AgentAvatar id="agent_reviewer" size="lg" />
        <AgentAvatar id="agent_coder" src={`${import.meta.env.BASE_URL}avatars/02.png`} size="lg" />
      </div>
    </div>
  )
}
