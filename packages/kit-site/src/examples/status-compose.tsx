import { Status, StatusIcon, StatusLabel } from "@prismshadow/penguin-kit"

export function StatusCompose() {
  return (
    <Status status="error" className="text-sm">
      <StatusIcon className="size-4" />
      <StatusLabel className="text-foreground font-medium">Build failed</StatusLabel>
      <span>after 2m 14s</span>
    </Status>
  )
}
