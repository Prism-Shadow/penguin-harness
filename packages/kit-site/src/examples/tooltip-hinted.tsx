import { KeyRoundIcon } from "lucide-react"

import { Hinted } from "@prismshadow/penguin-kit"

export function TooltipHinted() {
  return (
    <p className="flex items-center gap-1.5 text-sm">
      <Hinted mark hint="Waits for the key GITHUB_TOKEN">
        <KeyRoundIcon className="size-3.5 text-warning-mark" />
      </Hinted>
      <span>
        The token is{" "}
        <Hinted dotted hint="Kept on the server and never shown again">
          set
        </Hinted>
        .
      </span>
    </p>
  )
}
