import { Badge } from "@prismshadow/penguin-kit"

export function BadgeCustomColors() {
  return (
    <div className="flex flex-wrap gap-2">
      <Badge variant="success">Completed</Badge>
      <Badge variant="warning">Needs approval</Badge>
      <Badge variant="info">Queued</Badge>
      <Badge variant="destructive">Failed</Badge>
    </div>
  )
}
