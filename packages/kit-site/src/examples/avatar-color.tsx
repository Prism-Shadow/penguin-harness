import { Avatar, AvatarFallback, kindColorOf } from "@prismshadow/penguin-kit"

const teams = [
  { id: "team-design", name: "Design" },
  { id: "team-support", name: "Support" },
  { id: "team-events", name: "Events" },
]

export function AvatarColor() {
  return (
    <div className="flex flex-wrap items-center gap-6 text-sm">
      {teams.map((team) => (
        <span key={team.id} className="flex items-center gap-2">
          <Avatar>
            <AvatarFallback kind="group" color={kindColorOf(team.id)} />
          </Avatar>
          {team.name}
        </span>
      ))}
    </div>
  )
}
