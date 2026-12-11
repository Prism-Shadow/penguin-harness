import { Status, StatusIcon, StatusLabel } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The one failed session in the demo data.
const failedAt = "yesterday" in sessions.bumpBaseUi.when ? sessions.bumpBaseUi.when.yesterday : ""

export function StatusCompose() {
  return (
    <Status status="error" className="text-sm">
      <StatusIcon className="size-4" />
      <StatusLabel className="text-foreground font-medium">Bump Base UI to 1.6</StatusLabel>
      <span>{`failed yesterday at ${failedAt}`}</span>
    </Status>
  )
}
