import { CopyIcon } from "lucide-react"

import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

export function TooltipDemo() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="outline" size="icon" aria-label="Copy chat link" />
        }
      >
        <CopyIcon />
      </TooltipTrigger>
      <TooltipContent>Copy chat link</TooltipContent>
    </Tooltip>
  )
}
