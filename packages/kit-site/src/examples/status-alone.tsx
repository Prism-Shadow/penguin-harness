import { StatusIcon, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The one failed session in the demo data.
const failedAt = "yesterday" in sessions.bumpBaseUi.when ? sessions.bumpBaseUi.when.yesterday : ""

export function StatusAlone() {
  return (
    <div className="flex items-center gap-3">
      <Tooltip>
        <TooltipTrigger render={<span className="inline-flex" />}>
          <StatusIcon status="error" aria-label={`Failed yesterday at ${failedAt}`} />
        </TooltipTrigger>
        <TooltipContent>{`Failed yesterday at ${failedAt}`}</TooltipContent>
      </Tooltip>
      <span className="text-sm">Bump Base UI to 1.6</span>
    </div>
  )
}
