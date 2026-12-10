import { Avatar, AvatarBadge, AvatarFallback, AvatarImage, cn } from "@prismshadow/penguin-kit"

import { activeSessions } from "../blocks/demo-data"

// The same id always gets the same tone, so an agent keeps its color through renames.
const tones = [
  "bg-chart-1/15 text-chart-1",
  "bg-chart-2/15 text-chart-2",
  "bg-chart-3/15 text-chart-3",
  "bg-chart-4/15 text-chart-4",
  "bg-chart-5/15 text-chart-5",
]
function toneOf(id: string) {
  let hash = 0
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) | 0
  return tones[Math.abs(hash) % tones.length]
}

function AgentAvatar({
  id,
  name,
  emoji,
  src,
  running,
  size,
}: {
  id: string
  name: string
  emoji: string
  src?: string
  running?: boolean
  size?: "sm" | "default" | "lg"
}) {
  return (
    // A rounded square, not a circle: agents and people stay told apart at a glance.
    <Avatar size={size} className="rounded-md after:rounded-md">
      {src ? <AvatarImage src={src} alt={name} className="rounded-md" /> : null}
      <AvatarFallback className={cn("rounded-md text-base", toneOf(id))}>
        <span role="img" aria-label={name}>
          {emoji}
        </span>
      </AvatarFallback>
      {running ? <AvatarBadge className="bg-success" /> : null}
    </Avatar>
  )
}

// The Project's three agents. One is running while an active session uses its model.
const runs = (model: string) => activeSessions.some((s) => s.model === model)
const agents = [
  { id: "agent_coder", name: "Coder", emoji: "🧑‍💻", running: runs("opus") },
  { id: "agent_reviewer", name: "Reviewer", emoji: "🔍", running: runs("sonnet") },
  { id: "agent_planner", name: "Planner", emoji: "🗺️", running: runs("haiku") },
]

export function AvatarAgent() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        {agents.map((a) => (
          <AgentAvatar key={a.id} {...a} />
        ))}
      </div>
      <div className="flex items-center gap-3">
        <AgentAvatar id="agent_reviewer" name="Reviewer" emoji="🔍" size="sm" />
        <AgentAvatar id="agent_reviewer" name="Reviewer" emoji="🔍" />
        <AgentAvatar id="agent_reviewer" name="Reviewer" emoji="🔍" size="lg" />
        <AgentAvatar id="agent_coder" name="Coder" emoji="🧑‍💻" src={`${import.meta.env.BASE_URL}avatars/02.png`} size="lg" />
      </div>
    </div>
  )
}
